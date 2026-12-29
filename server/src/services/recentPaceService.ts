import { pool } from '../db/pool';
import { addDays, appToday, daysBetween } from './appClock';
import { categoryUnitsJson, parseUnits } from './categoryUnits';
import { toMainUnit } from './notifications/pace';

const WINDOW_DAYS = 28;
/** A first log a day or two ago must not read as a daily habit of that size. */
const MIN_DAYS = 7;

export interface RecentPace {
  /** The days the average is over */
  days: number;
  /** In the type's main unit; null when there is nothing to average */
  per_day: number | null;
  /** The type's main unit */
  unit: string;
}

/**
 * A member's daily average in one goal type, across all their goals of it, over the last 28 days
 * on the group's clock. The window ends today once something is logged today, otherwise yesterday,
 * so a day that is not over does not drag the average down. A member who started logging less than
 * 28 days ago is averaged since then. Entries of a unit without a rate are left out, and a
 * latest-reading type has no amount to average. Null for a type outside the member's group.
 */
export async function getRecentPace(
  member: { id: string; group_id: string },
  categoryId: string,
  today: string = appToday(),
): Promise<RecentPace | null> {
  const { rows: categories } = await pool.query(
    `SELECT c.goal_type, ${categoryUnitsJson('c.id')} AS units
     FROM categories c WHERE c.id = $1 AND c.group_id = $2`,
    [categoryId, member.group_id],
  );
  if (categories.length === 0) return null;
  const units = parseUnits(categories[0].units);
  const unit = (units.find((u) => u.is_main) ?? units[0])?.name ?? '';
  const nothing: RecentPace = { days: WINDOW_DAYS, per_day: null, unit };
  if (categories[0].goal_type === 'measurement') return nothing;

  const { rows } = await pool.query<{ unit: string; day: string; amount: string }>(
    `SELECT g.unit, pe.logged_for::text AS day, SUM(pe.value) AS amount
     FROM progress_entries pe
     JOIN goals g ON g.id = pe.goal_id
     WHERE g.user_id = $1 AND g.category_id = $2 AND pe.logged_for <= $3
     GROUP BY g.unit, pe.logged_for`,
    [member.id, categoryId, today],
  );
  const entries = rows.flatMap((r) => {
    const amount = toMainUnit(Number(r.amount), r.unit, units);
    return amount === null ? [] : [{ day: r.day, amount }];
  });
  if (entries.length === 0) return nothing;

  const end = entries.some((e) => e.day === today) ? today : addDays(today, -1);
  const start = addDays(end, 1 - WINDOW_DAYS);
  const first = entries.reduce((min, e) => (e.day < min ? e.day : min), today);
  const days = Math.min(Math.max(daysBetween(first, end) + 1, MIN_DAYS), WINDOW_DAYS);
  const total = entries.reduce((sum, e) => (e.day >= start ? sum + e.amount : sum), 0);
  if (total <= 0) return { ...nothing, days };
  return { days, per_day: Math.round((total / days) * 100) / 100, unit };
}
