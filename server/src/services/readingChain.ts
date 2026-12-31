/**
 * The readings of a latest-reading goal whose entries may be changes.
 *
 * An entry is a reading ("179.4 pounds" on the scale) or a change ("500 calories down"). `value`
 * holds the reading either way, so nothing that reads entries has to know the difference. A
 * change's reading depends on every entry before it, back to the last real reading, so it is worked
 * out again whenever an entry is added, edited, moved or deleted, or the goal's start changes.
 */
import type { PoolClient } from 'pg';
import type { CategoryUnit } from '../types';
import { categoryUnitsJson, parseUnits } from './categoryUnits';
import { toMainUnit } from './notifications/pace';

export interface ChainEntry {
  id: string;
  value: number;
  is_change: boolean;
  logged_value: number | null;
  logged_unit: string | null;
}

interface ChainGoal {
  start_value: number | null;
  unit: string;
  units: Pick<CategoryUnit, 'name' | 'to_base'>[];
}

/** `value` is stored with this many decimals. */
const round4 = (n: number) => Math.round(n * 1e4) / 1e4;

/** `amount` of `unit` in the goal's unit, or null when it cannot be converted. */
function inGoalUnit(goal: ChainGoal, amount: number, unit: string): number | null {
  if (unit.toLowerCase() === goal.unit.toLowerCase()) return amount;
  const main = toMainUnit(amount, unit, goal.units);
  const one = toMainUnit(1, goal.unit, goal.units);
  return main === null || !one ? null : main / one;
}

/**
 * The entries (oldest first) with the reading each one leads to. Rounded only in the result, so
 * small changes add up. A change that cannot be worked out keeps the reading it has.
 */
export function chainReadings(goal: ChainGoal, entries: ChainEntry[]): ChainEntry[] {
  let reading = goal.start_value;
  return entries.map((entry) => {
    const move = entry.is_change ? inGoalUnit(goal, entry.logged_value!, entry.logged_unit!) : null;
    reading = move === null || reading === null ? entry.value : reading + move;
    return { ...entry, value: round4(reading) };
  });
}

/**
 * Works the goal's readings out again and stores the ones that moved. Call it in the transaction
 * that changed an entry, with the goal's row locked, so two logs at once cannot miss each other.
 */
export async function rebuildReadings(client: PoolClient, goalId: string): Promise<void> {
  const { rows } = await client.query(
    `SELECT pe.id, pe.value, pe.is_change, pe.logged_value, pe.logged_unit
     FROM progress_entries pe WHERE pe.goal_id = $1
     ORDER BY pe.logged_for, pe.created_at, pe.id`,
    [goalId],
  );
  if (!rows.some((r) => r.is_change)) return;

  const { rows: goals } = await client.query(
    `SELECT g.start_value, g.unit, ${categoryUnitsJson('g.category_id')} AS units FROM goals g WHERE g.id = $1`,
    [goalId],
  );
  const goal: ChainGoal = {
    start_value: goals[0].start_value === null ? null : Number(goals[0].start_value),
    unit: goals[0].unit,
    units: parseUnits(goals[0].units),
  };
  const before: ChainEntry[] = rows.map((r) => ({
    ...r,
    value: Number(r.value),
    logged_value: r.logged_value === null ? null : Number(r.logged_value),
  }));
  const moved = chainReadings(goal, before).filter((e, i) => e.is_change && e.value !== before[i].value);
  if (moved.length === 0) return;
  await client.query(
    `UPDATE progress_entries pe SET value = m.value
     FROM unnest($1::uuid[], $2::numeric[]) AS m(id, value) WHERE pe.id = m.id`,
    [moved.map((e) => e.id), moved.map((e) => e.value)],
  );
}
