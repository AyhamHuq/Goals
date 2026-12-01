import { parseISO } from 'date-fns';
import { pool } from '../db/pool';
import { calcProgress } from './frequencyCalc';
import type { FrequencyType, GoalType } from '../types';

export interface GoalProgress {
  goal_id: string;
  user_id: string;
  title: string;
  unit: string;
  target_value: number;
  frequency_type: FrequencyType;
  /** 0-100, same math as the dashboards (frequencyCalc.calcProgress) */
  percentage: number;
}

/**
 * Every active goal of a group for one month, with its progress as of `asOf` (YYYY-MM-DD).
 * Shared by insights, challenge standings and the weekly export so they agree with the dashboards.
 */
export async function groupGoalProgress(
  groupId: string,
  periodKey: string,
  asOf: string,
): Promise<GoalProgress[]> {
  const { rows } = await pool.query(
    `SELECT g.id, g.user_id, g.title, g.unit, g.target_value, g.frequency_type, g.goal_type, g.start_value,
            CASE
              WHEN g.goal_type = 'measurement' THEN (
                SELECT pe.value FROM progress_entries pe
                WHERE pe.goal_id = g.id AND pe.logged_for <= $3
                ORDER BY pe.logged_for DESC, pe.created_at DESC LIMIT 1)
              ELSE (
                SELECT COALESCE(SUM(pe.value), 0) FROM progress_entries pe
                WHERE pe.goal_id = g.id AND pe.logged_for <= $3)
            END AS current_value
     FROM goals g
     JOIN users u ON u.id = g.user_id
     WHERE u.group_id = $1 AND g.period_key = $2 AND g.status = 'active' AND NOT g.is_archived
     ORDER BY g.created_at ASC`,
    [groupId, periodKey, asOf],
  );

  const ref = parseISO(asOf);
  return rows.map((row) => {
    const target = parseFloat(row.target_value);
    const start = row.start_value != null ? parseFloat(row.start_value) : undefined;
    const current = row.current_value != null ? parseFloat(row.current_value) : (start ?? target);
    const calc = calcProgress(
      row.frequency_type as FrequencyType,
      current,
      target,
      periodKey,
      ref,
      row.goal_type as GoalType,
      start,
    );
    return {
      goal_id: row.id,
      user_id: row.user_id,
      title: row.title,
      unit: row.unit,
      target_value: target,
      frequency_type: row.frequency_type as FrequencyType,
      percentage: Math.min(100, Math.max(0, Math.round(calc.percentage * 10) / 10)),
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
