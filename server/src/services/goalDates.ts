/**
 * Which goals a read covers, and what goalPlan.ts needs from a goal row. A goal has its own first
 * and last day (`start_date` / `end_date`, inclusive); `period_key` only names the month it starts
 * in, so nothing here reads it.
 *
 * The SQL pieces expect the goals table to be aliased `g`.
 */
import { pool } from '../db/pool';
import { isMonthGoal, monthProgress } from './goalPlan';
import type { GoalSchedule, MonthProgress, PlanGoal } from './goalPlan';
import { monthEnd } from './appClock';
import type { FrequencyType, GoalType } from '../types';

/** A real month written YYYY-MM. */
export const PERIOD_KEY = /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/;

/** A real calendar day written YYYY-MM-DD (2026-02-30 is not one). */
export function isIsoDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** The first and last day of a YYYY-MM month. */
export function monthBounds(periodKey: string): { first: string; last: string } {
  const first = `${periodKey}-01`;
  return { first, last: monthEnd(first) };
}

/** Select list that turns the dates of `SELECT g.*` back into YYYY-MM-DD (node-pg makes them Dates). */
export const GOAL_DATE_COLUMNS = 'g.start_date::text AS start_date, g.end_date::text AS end_date';

/** SQL: the goal runs on the day in `dayParam`. */
export const runsOnSql = (dayParam: string): string => `g.start_date <= ${dayParam}::date AND g.end_date >= ${dayParam}::date`;

/** SQL: the goal runs on any day from `firstParam` to `lastParam`. */
export const overlapsSql = (firstParam: string, lastParam: string): string =>
  `g.start_date <= ${lastParam}::date AND g.end_date >= ${firstParam}::date`;

/**
 * SQL: a one-month goal, exactly the calendar month starting on `firstParam` and on no season.
 * Only these are carried over, copied, or counted as "last month's goals".
 */
export const oneMonthGoalSql = (firstParam: string): string =>
  `g.season_id IS NULL AND g.start_date = ${firstParam}::date
   AND g.end_date = (${firstParam}::date + INTERVAL '1 month - 1 day')::date`;

/**
 * SQL: the last day that has come for the member in the table aliased `users`: the later of the
 * group's today (`todayParam`) and their own. An entry dated after it was logged ahead: it counts
 * on its day, not before.
 */
export const arrivedBySql = (users: string, todayParam: string, zoneParam: string): string =>
  `GREATEST(${todayParam}::date, (NOW() AT TIME ZONE COALESCE(${users}.timezone, ${zoneParam}))::date)`;

/** A goal row as node-pg returns it, with the dates selected as text. */
export interface PlanRow {
  start_date: string;
  end_date: string;
  frequency_type: FrequencyType;
  goal_type: GoalType;
  target_value: string | number;
  start_value?: string | number | null;
  schedule?: GoalSchedule | null;
}

export function planGoalOf(row: PlanRow): PlanGoal {
  return {
    start_date: row.start_date,
    end_date: row.end_date,
    frequency_type: row.frequency_type,
    goal_type: row.goal_type,
    target_value: Number(row.target_value),
    start_value: row.start_value != null ? Number(row.start_value) : null,
    schedule: row.schedule ?? null,
  };
}

/** Where a goal stands: the amount so far, or the latest reading. */
export interface GoalValues {
  /** As of the day asked for */
  current: number;
  /** As the month began */
  before: number;
}

interface ValueRow {
  goal_id: string;
  total: string;
  total_before: string;
  latest: string | null;
  latest_before: string | null;
}

/**
 * The values of many goals in one query, as of `day` and as of the start of the month beginning
 * on `monthFirst`. A reading goal without a reading stands at its start value.
 */
export async function goalValues(
  goals: readonly (PlanGoal & { id: string })[],
  day: string,
  monthFirst: string,
): Promise<Map<string, GoalValues>> {
  if (goals.length === 0) return new Map();
  const { rows } = await pool.query<ValueRow>(
    `SELECT goal_id,
            SUM(value) AS total,
            COALESCE(SUM(value) FILTER (WHERE logged_for < $3), 0) AS total_before,
            (ARRAY_AGG(value ORDER BY logged_for DESC, created_at DESC))[1] AS latest,
            (ARRAY_AGG(value ORDER BY logged_for DESC, created_at DESC) FILTER (WHERE logged_for < $3))[1] AS latest_before
     FROM progress_entries
     WHERE goal_id = ANY($1) AND logged_for <= $2
     GROUP BY goal_id`,
    [goals.map((g) => g.id), day, monthFirst],
  );
  const byGoal = new Map(rows.map((r) => [r.goal_id, r]));
  return new Map(
    goals.map((g) => {
      const row = byGoal.get(g.id);
      if (g.goal_type !== 'measurement') {
        return [g.id, { current: Number(row?.total ?? 0), before: Number(row?.total_before ?? 0) }];
      }
      const start = g.start_value ?? g.target_value;
      return [g.id, { current: Number(row?.latest ?? start), before: Number(row?.latest_before ?? start) }];
    }),
  );
}

/** A goal's share of the month, rounded as the API sends it; null for a goal that is one month. */
export function monthOf(goal: PlanGoal, periodKey: string, values: GoalValues, day: string): MonthProgress | null {
  if (isMonthGoal(goal)) return null;
  const month = monthProgress(goal, periodKey, values.before, values.current, day);
  if (!month || month.percentage === null) return month;
  return { ...month, percentage: Math.round(month.percentage * 100) / 100 };
}
