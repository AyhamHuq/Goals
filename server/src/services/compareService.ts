import { pool } from '../db/pool';
import { addDays, appToday, daysBetween } from './appClock';
import { phaseOn } from './goalPlan';
import { GOAL_DATE_COLUMNS, monthBounds, overlapsSql, planGoalOf } from './goalDates';
import type { PlanRow } from './goalDates';
import { categoryUnitsJson, parseUnits } from './categoryUnits';
import { toMainUnit } from './notifications/pace';
import type { GroupCompareMember, GroupCompareResponse } from './dashboardService';
import type { Season } from '../types';

/**
 * The Family race compares each member's progress over a month or a season in the selected type's
 * main unit.
 * Accumulation goals add logged amounts. Measurement goals track change from the starting reading.
 */

type CompareUser = GroupCompareMember['user'];

type CompareRefusal = { error: 'not_found' };

const round2 = (n: number) => Math.round(n * 100) / 100;

interface GoalDayRow extends PlanRow {
  user_id: string;
  display_name: string;
  avatar_color: string;
  sort_order: number;
  goal_id: string;
  unit: string;
  /** The last reading before the window, for a reading goal that runs into it from before */
  carried: string | number | null;
  carried_on: string | null;
  /** When the day's latest entry was made */
  logged_at: Date | null;
  /** YYYY-MM-DD, null for a goal with no entries in the window */
  day: string | null;
  amount: string | number;
}

/**
 * Everyone's progress in `categoryId` over `over` (a YYYY-MM month, or a season), from its first
 * day to the viewed day (`referenceDate`, or today on the group's clock) clamped into it.
 *
 * - A window that has not started has `days: 0` and empty `daily` arrays (the dashboards pin such a
 *   month to day 1; a race over zero days has nothing to draw).
 * - Every goal that runs in the window counts, with the entries logged inside it. A season counts
 *   everything logged between its dates, whichever goal it was logged to.
 * - Only active, unarchived goals count. Goals waiting for approval are private to their owner.
 * - `progress_entries.value` is stored in the goal's own unit; each goal converts to the main unit
 *   with its unit's to_base. A goal whose unit has no rate is listed in `unconverted` and adds nothing.
 * - A measurement goal contributes the change between its latest reading each day and its
 *   previous reading: the one before the month for a goal that began earlier, else its start
 *   value. Movement the way the goal was headed on that day (phaseOn) is positive.
 *   Over a season a person's readings are one series whatever goal they are on, so two goals
 *   running side by side do not count the same change twice: each reading is compared with the
 *   one before it, and the first with the last reading before the season (from a goal that runs
 *   into it), else its own goal's start value.
 * - Answers `not_found` for a category of another group or one that is not approved.
 */
export async function getGroupCompare(
  groupId: string,
  categoryId: string,
  over: string | Season,
  referenceDate?: string,
): Promise<GroupCompareResponse | CompareRefusal> {
  const catResult = await pool.query(
    `SELECT c.id, c.name, c.goal_type, c.status, ${categoryUnitsJson('c.id')} AS units
     FROM categories c
     WHERE c.id = $1 AND c.group_id = $2`,
    [categoryId, groupId],
  );
  const cat = catResult.rows[0];
  if (!cat || cat.status !== 'approved') return { error: 'not_found' };
  const measurement = cat.goal_type === 'measurement';
  const units = parseUnits(cat.units);

  const season = typeof over === 'string' ? null : over;
  const { first: start, last: lastDay } =
    typeof over === 'string' ? monthBounds(over) : { first: over.start_date, last: over.end_date };
  const viewed = referenceDate ?? appToday();
  const end = viewed < lastDay ? viewed : lastDay;
  const days = Math.max(daysBetween(start, end) + 1, 0);

  // One query for the whole group. `end` is before `start` for a window that has not begun, so the
  // window is empty and only the goals come back.
  const dailyValue = measurement
    ? '(ARRAY_AGG(pe.value ORDER BY pe.created_at DESC, pe.id DESC))[1]'
    : 'SUM(pe.value)';
  const lastBefore = (column: string) =>
    measurement
      ? `CASE WHEN g.start_date < $3::date AND g.end_date >= $3::date THEN (
           SELECT before.${column} FROM progress_entries before
           WHERE before.goal_id = g.id AND before.logged_for < $3::date
           ORDER BY before.logged_for DESC, before.created_at DESC, before.id DESC LIMIT 1) END`
      : 'NULL';
  // A goal that runs in the window shows its owner even before they log. A season also counts
  // entries on goals whose dates have since moved off it.
  const inWindow = overlapsSql('$3', '$4');
  const { rows } = await pool.query<GoalDayRow>(
    `SELECT u.id AS user_id, u.display_name, u.avatar_color, u.sort_order,
            g.id AS goal_id, g.unit, g.start_value, g.target_value, g.frequency_type, g.goal_type, g.schedule,
            ${GOAL_DATE_COLUMNS},
            ${lastBefore('value')} AS carried,
            ${lastBefore('logged_for::text')} AS carried_on,
            MAX(pe.created_at) AS logged_at,
            to_char(pe.logged_for, 'YYYY-MM-DD') AS day,
            COALESCE(${dailyValue}, 0) AS amount
     FROM goals g
     JOIN users u ON u.id = g.user_id
     LEFT JOIN progress_entries pe ON pe.goal_id = g.id AND pe.logged_for BETWEEN $3 AND $5
     WHERE u.group_id = $1 AND g.category_id = $2 AND ${season ? `(${inWindow} OR pe.id IS NOT NULL)` : inWindow}
       AND g.status = 'active' AND NOT g.is_archived
     GROUP BY u.id, g.id, pe.logged_for
     ORDER BY u.sort_order, u.created_at, g.created_at, pe.logged_for`,
    [groupId, categoryId, start, lastDay, days === 0 ? addDays(start, -1) : end],
  );

  interface Acc {
    user: CompareUser;
    sortOrder: number;
    goalIds: Set<string>;
    daily: number[];
  }
  const people = new Map<string, Acc>();
  const rateByGoal = new Map<string, number | null>();
  /** The last reading seen, in the main unit, per goal (per person over a season) */
  const latestBySeries = new Map<string, number>();
  const unconverted: GroupCompareResponse['unconverted'] = [];

  // Over a season the readings of all of a person's goals are walked in the order they were taken
  const seriesKey = (row: GoalDayRow) => (season ? row.user_id : row.goal_id);
  if (season && measurement) {
    const carriedOn = new Map<string, string>();
    for (const row of rows) {
      const rate = toMainUnit(1, row.unit, units);
      if (rate === null || row.carried_on === null || row.carried_on <= (carriedOn.get(row.user_id) ?? '')) continue;
      carriedOn.set(row.user_id, row.carried_on);
      latestBySeries.set(row.user_id, Number(row.carried) * rate);
    }
    // Stable, so people stay in their order where nothing was logged
    rows.sort(
      (a, b) =>
        (a.day ?? '').localeCompare(b.day ?? '') || (a.logged_at?.getTime() ?? 0) - (b.logged_at?.getTime() ?? 0),
    );
  }
  for (const row of rows) {
    const user: CompareUser = { id: row.user_id, display_name: row.display_name, avatar_color: row.avatar_color };
    if (!rateByGoal.has(row.goal_id)) {
      const rate = toMainUnit(1, row.unit, units);
      rateByGoal.set(row.goal_id, rate);
      if (rate === null) unconverted.push({ user, unit: row.unit });
      else {
        let acc = people.get(row.user_id);
        if (!acc) {
          acc = { user, sortOrder: Number(row.sort_order), goalIds: new Set(), daily: new Array(days).fill(0) };
          people.set(row.user_id, acc);
        }
        acc.goalIds.add(row.goal_id);
      }
    }
    const rate = rateByGoal.get(row.goal_id);
    if (rate == null || row.day === null) continue;
    const index = daysBetween(start, row.day);
    if (index < 0 || index >= days) continue;
    const value = Number(row.amount) * rate;
    let amount = value;
    if (measurement) {
      if (row.start_value === null) continue;
      const previous = latestBySeries.get(seriesKey(row)) ?? Number(row.carried ?? row.start_value) * rate;
      // Which way the goal was headed that day: a cut then a bulk counts both
      amount = (value - previous) * phaseOn({ ...planGoalOf(row), goal_type: 'measurement' }, row.day)!.direction;
      latestBySeries.set(seriesKey(row), value);
    }
    people.get(row.user_id)!.daily[index] += amount;
  }

  const members: (GroupCompareMember & { sortOrder: number })[] = [...people.values()].map((p) => {
    let total = 0;
    const daily = p.daily.map((amount) => {
      const previousTotal = total;
      total += amount;
      // Round the change between displayed measurement totals so small conversions build up.
      return measurement ? round2(round2(total) - round2(previousTotal)) : round2(amount);
    });
    return { user: p.user, goal_count: p.goalIds.size, daily, total: round2(total), sortOrder: p.sortOrder };
  });
  members.sort((a, b) => b.total - a.total || a.sortOrder - b.sortOrder);

  return {
    category: { id: cat.id, name: cat.name, units },
    period_key: typeof over === 'string' ? over : null,
    season: season && { id: season.id, name: season.name },
    start_date: start,
    end_date: days === 0 ? start : end,
    days,
    members: members.map(({ sortOrder: _sortOrder, ...m }) => m),
    unconverted,
  };
}
