/**
 * The facts a notification is built from: where each of a member's goals stands, which one most
 * needs attention, the streak, who in the family finished today. Reads the database; the words are
 * composer.ts's job.
 *
 * Numbers match the dashboard: progress is the same sum (or latest reading) of
 * `progress_entries.value` up to the date, paced by goalPlan.ts. `value` is stored in the goal's
 * own unit (`logged_unit`/`logged_value` only remember what the member typed), so there is no unit
 * conversion to do here and every amount is in the goal's unit.
 *
 * `localDate` is the member's own date. The goals are those running on it, so a member west of the
 * app's zone can be a few hours into a new month before the dashboard is. Triggers that must agree
 * with the dashboard to the hour pass `appToday()` instead.
 */
import { pool } from '../../db/pool';
import { dayOfGoal, goalLength, isMonthGoal, isRestDay, plannedOn, planTotal, progressOf } from '../goalPlan';
import { GOAL_DATE_COLUMNS, oneMonthGoalSql, planGoalOf, runsOnSql } from '../goalDates';
import type { PlanRow } from '../goalDates';
import { getUserStreak } from '../streakService';
import { parseISO } from 'date-fns';
import {
  buildPaceGoal,
  neededToday,
  paceDelta,
  requiredPerDay,
} from './pace';
import type { GoalFacts } from './types';

/** SQL: a goal's progress as of the date in `dateParam` (a sum, or the latest reading for a measurement goal). */
const currentValueSql = (dateParam: string, op: '<=' | '<') => `
  CASE
    WHEN g.goal_type = 'measurement' THEN (
      SELECT pe.value FROM progress_entries pe
      WHERE pe.goal_id = g.id AND pe.logged_for ${op} ${dateParam}
      ORDER BY pe.logged_for DESC, pe.created_at DESC LIMIT 1)
    ELSE (
      SELECT COALESCE(SUM(pe.value), 0) FROM progress_entries pe
      WHERE pe.goal_id = g.id AND pe.logged_for ${op} ${dateParam})
  END`;

interface GoalRow extends PlanRow {
  id: string;
  user_id?: string;
  title: string;
  unit: string;
  season_name?: string | null;
  category_name: string | null;
  current_value: string | null;
}

const toNumber = (v: string | null): number | null => (v == null ? null : parseFloat(v));

/** A goal's current value, with the dashboard's fallback for a measurement goal with no reading yet. */
function currentOf(row: GoalRow): number {
  const current = toNumber(row.current_value);
  if (current !== null) return current;
  return Number(row.start_value ?? row.target_value);
}

/** The columns planGoalOf needs beyond the goal's own target, frequency and kind. */
const PLAN_COLUMNS = `g.schedule, ${GOAL_DATE_COLUMNS}`;

/**
 * The member's active goals running on `localDate`, as the composer needs them: progress, how far
 * ahead or behind pace, what puts them back on pace today, and the days left. Oldest goal first.
 * Goals waiting for approval or archived are left out. `oneMonthOnly` keeps just the goals that
 * are that calendar month, for what is said about a month ending or carrying over. `memberDay`,
 * when the member's own date differs from `localDate`, decides their rest days.
 */
export async function goalFacts(
  userId: string,
  localDate: string,
  options: { oneMonthOnly?: boolean; memberDay?: string } = {},
): Promise<GoalFacts[]> {
  const { rows } = await pool.query<GoalRow>(
    `SELECT g.id, g.title, g.unit, g.target_value, g.frequency_type, g.goal_type, g.start_value,
            ${PLAN_COLUMNS}, c.name AS category_name, s.name AS season_name,
            ${currentValueSql('$2', '<=')} AS current_value
     FROM goals g
     LEFT JOIN categories c ON c.id = g.category_id
     LEFT JOIN seasons s ON s.id = g.season_id
     WHERE g.user_id = $1 AND ${runsOnSql('$2')} AND g.status = 'active' AND NOT g.is_archived
       ${options.oneMonthOnly ? `AND ${oneMonthGoalSql('$3')}` : ''}
     ORDER BY g.created_at ASC`,
    options.oneMonthOnly ? [userId, localDate, `${localDate.slice(0, 7)}-01`] : [userId, localDate],
  );
  return rows.map((row) => toFacts(row, localDate, options.memberDay ?? localDate));
}

function toFacts(row: GoalRow, localDate: string, memberDay: string): GoalFacts {
  const plan = planGoalOf(row);
  const pace = buildPaceGoal({ ...plan, current: currentOf(row), unit: row.unit }, localDate);
  const done = pace.percentage >= 100;
  const delta = paceDelta(pace);

  // Points of the whole target the goal is behind, comparable across goal types
  let gapPct = 0;
  if (delta !== null && delta < 0) {
    const span =
      plan.goal_type === 'measurement' ? Math.abs(plan.target_value - (plan.start_value ?? pace.current)) : planTotal(plan);
    gapPct = span > 0 ? (-delta / span) * 100 : 0;
  }
  const daysElapsed = dayOfGoal(plan, localDate);

  return {
    goalId: row.id,
    title: row.title,
    categoryName: row.category_name,
    unit: row.unit,
    frequencyType: plan.frequency_type,
    goalType: plan.goal_type,
    target: plan.target_value,
    ...(plan.goal_type === 'accumulation' && { total: Math.round(planTotal(plan) * 100) / 100 }),
    restDay: isRestDay(plan, memberDay),
    ...(plan.schedule &&
      plan.goal_type === 'accumulation' && { plannedToday: Math.round(plannedOn(plan, memberDay) * 100) / 100 }),
    done: pace.current,
    percentage: pace.percentage,
    paceDelta: delta === null ? null : Math.round(delta * 100) / 100,
    neededToday: done ? 0 : neededToday(pace),
    daysElapsed,
    daysLeft: goalLength(plan) - daysElapsed,
    monthGoal: isMonthGoal(plan),
    seasonName: row.season_name ?? null,
    requiredPerDay: done ? 0 : Math.round(requiredPerDay(pace) * 100) / 100,
    paceGapPct: Math.round(gapPct * 100) / 100,
  };
}

/**
 * The goal that most needs attention: the one furthest behind pace relative to its target, among
 * goals that need something today (`neededToday > 0`) and are not resting. Ties go to the goal that is less complete,
 * then to the earlier goal in the list. null when every goal is on pace, ahead, done or resting.
 */
export function pickFocusGoal(facts: readonly GoalFacts[]): GoalFacts | null {
  let best: GoalFacts | null = null;
  for (const f of facts) {
    if (f.restDay || f.neededToday <= 0 || f.percentage >= 100) continue;
    if (best === null || behindRank(f) > behindRank(best) || (behindRank(f) === behindRank(best) && f.percentage < best.percentage)) {
      best = f;
    }
  }
  return best;
}

/** How far behind a goal is, in points of its target; falls back to the amount needed over the target. */
function behindRank(f: GoalFacts): number {
  return f.paceGapPct ?? (f.target > 0 ? (f.neededToday / f.target) * 100 : 0);
}

export interface StreakFacts {
  /** The member's current streak as getUserStreak defines it (today or yesterday ends it) */
  streak: number;
}

/** The streak as of `date` (YYYY-MM-DD). The definition of "a day that counts" lives in streakService. */
export async function streakFacts(userId: string, date: string): Promise<StreakFacts> {
  return { streak: await getUserStreak(userId, parseISO(`${date}T00:00:00Z`)) };
}

/**
 * Whether the member logged anything, or closed out, on `localDate` on their own clock: a
 * `progress_entries.created_at` that falls on that date in `timeZone`, or a close-out for it. An
 * entry logged ahead counts on the day it is for, not on the day it was typed.
 */
export async function loggedToday(userId: string, localDate: string, timeZone: string): Promise<boolean> {
  const { rows } = await pool.query(
    `SELECT 1 FROM progress_entries pe JOIN goals g ON g.id = pe.goal_id
     WHERE g.user_id = $1
       AND (((pe.created_at AT TIME ZONE $3::text)::date = $2::date AND pe.logged_for <= $2::date)
         OR (pe.logged_for = $2::date AND (pe.created_at AT TIME ZONE $3::text)::date < $2::date))
     UNION ALL
     SELECT 1 FROM daily_completions WHERE user_id = $1 AND completed_date = $2::date
     LIMIT 1`,
    [userId, localDate, timeZone],
  );
  return rows.length > 0;
}

export interface FamilyFinisher {
  userId: string;
  displayName: string;
  /** Titles of the goals they finished today */
  goalTitles: string[];
}

/**
 * The group members (not `excludeUserId`) who finished a goal today: a goal running today that reached
 * 100% with an entry logged on `localDate` and was below 100% before it. Oldest member first.
 * Only ever who finished: callers must not turn this into who has not.
 */
export async function familyFinishes(groupId: string, localDate: string, excludeUserId: string): Promise<FamilyFinisher[]> {
  const { rows } = await pool.query<GoalRow & { user_id: string; display_name: string; before_value: string | null }>(
    `SELECT g.id, g.user_id, g.title, g.unit, g.target_value, g.frequency_type, g.goal_type, g.start_value,
            ${PLAN_COLUMNS}, NULL AS category_name, u.display_name,
            ${currentValueSql('$3', '<=')} AS current_value,
            ${currentValueSql('$3', '<')} AS before_value
     FROM goals g
     JOIN users u ON u.id = g.user_id
     WHERE u.group_id = $1 AND u.id <> $2 AND ${runsOnSql('$3')}
       AND g.status = 'active' AND NOT g.is_archived
       AND EXISTS (SELECT 1 FROM progress_entries pe WHERE pe.goal_id = g.id AND pe.logged_for = $3)
     ORDER BY u.created_at ASC, g.created_at ASC`,
    [groupId, excludeUserId, localDate],
  );

  const byUser = new Map<string, FamilyFinisher>();
  for (const row of rows) {
    const plan = planGoalOf(row);
    const percentage = (value: number) => progressOf(plan, value, localDate);
    const now = currentOf(row);
    // Before today: no entries means the start value (measurement) or nothing (accumulation)
    const before = row.before_value != null ? parseFloat(row.before_value) : (plan.start_value ?? 0);
    if (percentage(now) >= 100 && percentage(before) < 100) {
      const entry = byUser.get(row.user_id) ?? { userId: row.user_id, displayName: row.display_name, goalTitles: [] };
      entry.goalTitles.push(row.title);
      byUser.set(row.user_id, entry);
    }
  }
  return [...byUser.values()];
}
