import { pool } from '../db/pool';
import { paceOf } from './goalPlan';
import { GOAL_DATE_COLUMNS, goalValues, monthBounds, monthOf, overlapsSql, planGoalOf } from './goalDates';
import type { FrequencyType } from '../types';

export interface GoalProgress {
  goal_id: string;
  user_id: string;
  title: string;
  unit: string;
  target_value: number;
  frequency_type: FrequencyType;
  /** 0-100, same math as the dashboards: the month's share for a goal that is not one month */
  percentage: number;
}

/**
 * Every active goal of a group that runs in one month, with its progress as of `asOf`
 * (YYYY-MM-DD). A longer goal counts only the month's share, and is left out when nothing was
 * planned in the month. Shared by insights, challenge standings and the weekly export so they
 * agree with the dashboards.
 */
export async function groupGoalProgress(
  groupId: string,
  periodKey: string,
  asOf: string,
): Promise<GoalProgress[]> {
  const { first, last } = monthBounds(periodKey);
  const { rows } = await pool.query(
    `SELECT g.id, g.user_id, g.title, g.unit, g.target_value, g.frequency_type, g.goal_type, g.start_value,
            g.schedule, ${GOAL_DATE_COLUMNS}
     FROM goals g
     JOIN users u ON u.id = g.user_id
     WHERE u.group_id = $1 AND ${overlapsSql('$2', '$3')} AND g.status = 'active' AND NOT g.is_archived
     ORDER BY g.created_at ASC`,
    [groupId, first, last],
  );
  const goals = rows.map((row) => ({ row, plan: { id: row.id as string, ...planGoalOf(row) } }));
  const values = await goalValues(goals.map((g) => g.plan), asOf, first);

  return goals.flatMap(({ row, plan }) => {
    const value = values.get(plan.id)!;
    const month = monthOf(plan, periodKey, value, asOf);
    const percentage = month ? month.percentage : paceOf(plan, value.current, asOf).percentage;
    if (percentage === null) return [];
    return {
      goal_id: row.id,
      user_id: row.user_id,
      title: row.title,
      unit: row.unit,
      target_value: plan.target_value,
      frequency_type: plan.frequency_type,
      percentage: Math.min(100, Math.max(0, Math.round(percentage * 10) / 10)),
    };
  });
}

/** Average progress per person across their own goals; people with no goals are absent. */
export function averageByUser(goals: GoalProgress[]): Map<string, number> {
  const sums = new Map<string, { total: number; n: number }>();
  for (const g of goals) {
    const s = sums.get(g.user_id) ?? { total: 0, n: 0 };
    s.total += g.percentage;
    s.n += 1;
    sums.set(g.user_id, s);
  }
  const out = new Map<string, number>();
  for (const [id, s] of sums) out.set(id, Math.round((s.total / s.n) * 10) / 10);
  return out;
}
