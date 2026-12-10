import { pool } from '../db/pool';
import { addDays, appToday, daysBetween, monthEnd } from './appClock';
import { categoryUnitsJson, parseUnits } from './categoryUnits';
import { toMainUnit } from './notifications/pace';
import type { GroupCompareMember, GroupCompareResponse } from './dashboardService';

/**
 * The Family race view: for one goal type, what each member logged this month, in the type's main
 * unit. Amounts are compared, never each person's percentage of their own target, so frequency
 * (daily, weekly, total) does not matter here.
 */

type CompareUser = GroupCompareMember['user'];

/** Why there is nothing to compare: the type is not one of the group's approved types, or has no amounts. */
export type CompareRefusal = { error: 'not_found' | 'not_comparable' };

const round2 = (n: number) => Math.round(n * 100) / 100;

interface GoalDayRow {
  user_id: string;
  display_name: string;
  avatar_color: string;
  sort_order: number;
  goal_id: string;
  unit: string;
  /** YYYY-MM-DD, null for a goal with no entries in the window */
  day: string | null;
  amount: string | number;
}

/**
 * Everyone's logged amounts in `categoryId` for `periodKey`, from the 1st to the viewed day
 * (`referenceDate`, or today on the group's clock) clamped into the month.
 *
 * - A month that has not started has `days: 0` and empty `daily` arrays (the dashboards pin such a
 *   month to day 1; a race over zero days has nothing to draw).
 * - Only active, unarchived goals count. Goals waiting for approval are private to their owner.
 * - `progress_entries.value` is stored in the goal's own unit; each goal converts to the main unit
 *   with its unit's to_base. A goal whose unit has no rate is listed in `unconverted` and adds nothing.
 * - Answers `not_found` for a category of another group or one that is not approved, and
 *   `not_comparable` for a measurement type (a reading is not an amount you can add up).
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
  if (cat.goal_type === 'measurement') return { error: 'not_comparable' };
  const units = parseUnits(cat.units);

  const start = `${periodKey}-01`;
  const viewed = referenceDate ?? appToday();
  const lastDay = monthEnd(start);
  const end = viewed < lastDay ? viewed : lastDay;
  const days = Math.max(daysBetween(start, end) + 1, 0);

  // One query for the whole group. `end` is before `start` for a month that has not begun, so the
  // window is empty and only the goals come back.
  const { rows } = await pool.query<GoalDayRow>(
    `SELECT u.id AS user_id, u.display_name, u.avatar_color, u.sort_order,
            g.id AS goal_id, g.unit,
            to_char(pe.logged_for, 'YYYY-MM-DD') AS day,
            COALESCE(SUM(pe.value), 0) AS amount
     FROM goals g
     JOIN users u ON u.id = g.user_id
     LEFT JOIN progress_entries pe ON pe.goal_id = g.id AND pe.logged_for BETWEEN $4 AND $5
     WHERE u.group_id = $1 AND g.category_id = $2 AND g.period_key = $3
       AND g.status = 'active' AND NOT g.is_archived
     GROUP BY u.id, g.id, pe.logged_for
     ORDER BY u.sort_order, u.created_at, g.created_at, pe.logged_for`,
    [groupId, categoryId, periodKey, start, days === 0 ? addDays(start, -1) : end],
  );

  interface Acc {
    user: CompareUser;
    sortOrder: number;
    goalIds: Set<string>;
    daily: number[];
  }
  const people = new Map<string, Acc>();
  const rateByGoal = new Map<string, number | null>();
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
    people.get(row.user_id)!.daily[index] += Number(row.amount) * rate;
  }

  const members: (GroupCompareMember & { sortOrder: number })[] = [...people.values()].map((p) => ({
    user: p.user,
    goal_count: p.goalIds.size,
    daily: p.daily.map(round2),
    total: round2(p.daily.reduce((sum, v) => sum + v, 0)),
    sortOrder: p.sortOrder,
  }));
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
