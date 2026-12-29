import { pool } from '../db/pool';
import { addDays, appToday, daysBetween } from './appClock';
import { phaseOn } from './goalPlan';
import { GOAL_DATE_COLUMNS, monthBounds, overlapsSql, planGoalOf } from './goalDates';
import type { PlanRow } from './goalDates';
import { categoryUnitsJson, parseUnits } from './categoryUnits';
import { toMainUnit } from './notifications/pace';
import type { GroupCompareMember, GroupCompareResponse } from './dashboardService';

/**
 * The Family race compares each member's progress this month in the selected type's main unit.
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
  /** The last reading before the month, for a reading goal that began before it */
  carried: string | number | null;
  /** YYYY-MM-DD, null for a goal with no entries in the window */
  day: string | null;
  amount: string | number;
}

/**
 * Everyone's progress in `categoryId` for `periodKey`, from the 1st to the viewed day
 * (`referenceDate`, or today on the group's clock) clamped into the month.
 *
 * - A month that has not started has `days: 0` and empty `daily` arrays (the dashboards pin such a
 *   month to day 1; a race over zero days has nothing to draw).
 * - Every goal that runs in the month counts, with the entries logged inside the month.
 * - Only active, unarchived goals count. Goals waiting for approval are private to their owner.
 * - `progress_entries.value` is stored in the goal's own unit; each goal converts to the main unit
 *   with its unit's to_base. A goal whose unit has no rate is listed in `unconverted` and adds nothing.
 * - A measurement goal contributes the change between its latest reading each day and its
 *   previous reading: the one before the month for a goal that began earlier, else its start
 *   value. Movement the way the goal was headed on that day (phaseOn) is positive.
 * - Answers `not_found` for a category of another group or one that is not approved.
 */
export async function getGroupCompare(
  groupId: string,
  categoryId: string,
  periodKey: string,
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

  const { first: start, last: lastDay } = monthBounds(periodKey);
  const viewed = referenceDate ?? appToday();
  const end = viewed < lastDay ? viewed : lastDay;
  const days = Math.max(daysBetween(start, end) + 1, 0);

  // One query for the whole group. `end` is before `start` for a month that has not begun, so the
  // window is empty and only the goals come back.
  const dailyValue = measurement
    ? '(ARRAY_AGG(pe.value ORDER BY pe.created_at DESC, pe.id DESC))[1]'
    : 'SUM(pe.value)';
  const carried = measurement
    ? `CASE WHEN g.start_date < $3::date THEN (
         SELECT before.value FROM progress_entries before
         WHERE before.goal_id = g.id AND before.logged_for < $3::date
         ORDER BY before.logged_for DESC, before.created_at DESC, before.id DESC LIMIT 1) END`
    : 'NULL';
  const { rows } = await pool.query<GoalDayRow>(
    `SELECT u.id AS user_id, u.display_name, u.avatar_color, u.sort_order,
            g.id AS goal_id, g.unit, g.start_value, g.target_value, g.frequency_type, g.goal_type, g.schedule,
            ${GOAL_DATE_COLUMNS},
            ${carried} AS carried,
            to_char(pe.logged_for, 'YYYY-MM-DD') AS day,
            COALESCE(${dailyValue}, 0) AS amount
     FROM goals g
     JOIN users u ON u.id = g.user_id
     LEFT JOIN progress_entries pe ON pe.goal_id = g.id AND pe.logged_for BETWEEN $3 AND $5
     WHERE u.group_id = $1 AND g.category_id = $2 AND ${overlapsSql('$3', '$4')}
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
  const latestByGoal = new Map<string, number>();
  const unconverted: GroupCompareResponse['unconverted'] = [];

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
    const reading = Number(row.amount);
    let amount = reading;
    if (measurement) {
      if (row.start_value === null) continue;
      const previous = latestByGoal.get(row.goal_id) ?? Number(row.carried ?? row.start_value);
      // Which way the goal was headed that day: a cut then a bulk counts both
      amount = (reading - previous) * phaseOn({ ...planGoalOf(row), goal_type: 'measurement' }, row.day)!.direction;
      latestByGoal.set(row.goal_id, reading);
    }
    people.get(row.user_id)!.daily[index] += amount * rate;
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
    period_key: periodKey,
    start_date: start,
    end_date: days === 0 ? start : end,
    days,
    members: members.map(({ sortOrder: _sortOrder, ...m }) => m),
    unconverted,
  };
}
