import type { CategoryUnit } from '../types';

/*
 * Unit helpers over a category's unit list (goal.category.units). A unit's `to_base` is how many
 * main units one of it is (main = 1); `null` means it has no rate yet, so it cannot be converted.
 * Names are matched ignoring case, because goals store the unit as free text.
 */

type Units = readonly CategoryUnit[] | null | undefined;

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** The unit's rate, or null when the unit is unknown or has no rate. */
function rateOf(name: string, units: Units): number | null {
  return units?.find((u) => sameName(u.name, name))?.to_base ?? null;
}

/** Convert a value between two units of a category. Unchanged when it cannot be converted. */
export function convertUnit(value: number, fromUnit: string, toUnit: string, units: Units): number {
  if (sameName(fromUnit, toUnit)) return value;
  const from = rateOf(fromUnit, units);
  const to = rateOf(toUnit, units);
  if (from === null || to === null) return value;
  return (value * from) / to;
}

/**
 * Names of the units `unit` can be converted to (both rates set), `unit` itself included, in the
 * list's order. Empty when `unit` has no rate or is not in the list.
 */
export function convertibleUnits(unit: string, units: Units): string[] {
  if (rateOf(unit, units) === null) return [];
  return (units ?? []).filter((u) => u.to_base !== null).map((u) => u.name);
}

/** "1 juz = 20 pages": the bigger unit first, or null when either unit has no rate. */
export function rateLabel(a: CategoryUnit, b: CategoryUnit): string | null {
  if (a.to_base === null || b.to_base === null) return null;
  const [bigger, smaller] = a.to_base >= b.to_base ? [a, b] : [b, a];
  const n = (bigger.to_base as number) / (smaller.to_base as number);
  const shown = n >= 100 ? Math.round(n) : parseFloat(n.toFixed(2));
  return `1 ${bigger.name} = ${shown} ${smaller.name}`;
}
