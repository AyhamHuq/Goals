import type { CategoryUnit, ProgressEntry } from '../types';

/*
 * A port of chainReadings in server/src/services/readingChain.ts: a change ("500 calories down")
 * gets the reading it leads to from the entry before it.
 */

type Units = readonly Pick<CategoryUnit, 'name' | 'to_base'>[];

export type ChainEntry = Pick<ProgressEntry, 'value' | 'is_change' | 'logged_value' | 'logged_unit'>;

interface ChainGoal {
  start_value: number | null;
  unit: string;
  units: Units;
}

export const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** `value` of `unit` in the type's main unit; null when the unit has no rate (unlike convertUnit, which passes it through). */
export function toMainUnit(value: number, unit: string, units: Units): number | null {
  const rate = units.find((u) => sameName(u.name, unit))?.to_base ?? null;
  return rate === null ? null : value * rate;
}

/** An entry's value is kept to four decimals: two of a pound are 35 calories. */
export const round4 = (n: number) => Math.round(n * 1e4) / 1e4;

function inGoalUnit(goal: ChainGoal, amount: number, unit: string): number | null {
  if (sameName(unit, goal.unit)) return amount;
  const main = toMainUnit(amount, unit, goal.units);
  const one = toMainUnit(1, goal.unit, goal.units);
  return main === null || !one ? null : main / one;
}

/** The entries (oldest first) with their readings. Rounded only in the result, so small changes add up. */
export function chainReadings<T extends ChainEntry>(goal: ChainGoal, entries: T[]): T[] {
  let reading = goal.start_value;
  return entries.map((entry) => {
    const move = entry.is_change ? inGoalUnit(goal, entry.logged_value!, entry.logged_unit!) : null;
    reading = move === null || reading === null ? entry.value : reading + move;
    return { ...entry, value: round4(reading) };
  });
}
