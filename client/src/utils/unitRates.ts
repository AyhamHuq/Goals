import type { CategoryUnit } from '../types';
import { rateLabel } from '../constants/unitConversions';

/*
 * Maths for the "1 X = n Y" rate rows. The server stores `to_base`: how many main units one of a
 * unit is (the main unit is 1). People type the rate the other way round or against any unit, so
 * these convert between what is typed and what is stored.
 */

/** A positive finite number from text, or null. */
export function parsePositive(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const n = Number(trimmed);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Drop float noise (0.30000000000000004) before a rate is stored or compared. */
const clean = (n: number) => parseFloat(n.toPrecision(10));

/** A rate as shown in an input: at most 6 significant digits, no trailing zeros. */
export function fmtRate(n: number): string {
  return String(parseFloat(n.toPrecision(6)));
}

/** "1 X = n Y" against an existing unit Y: X's `to_base`. */
export function toBaseFromReference(n: number, referenceToBase: number): number {
  return clean(n * referenceToBase);
}

/** The n in "1 X = n Y" for X and Y's `to_base` values. */
export function rateAgainst(unitToBase: number, referenceToBase: number): number {
  return clean(unitToBase / referenceToBase);
}

/**
 * A rate against the main unit. Not flipped: "1 main = n unit" (1 lap = 25 meters);
 * flipped: "1 unit = n main" (1 juz = 20 pages).
 */
export function toBaseFromMainRate(n: number, flipped: boolean): number {
  return flipped ? clean(n) : clean(1 / n);
}

export function mainRateFromToBase(toBase: number, flipped: boolean): number {
  return flipped ? clean(toBase) : clean(1 / toBase);
}

/** Read "1 juz = 20 pages" (the bigger unit first) when the unit is at least a main unit. */
export function prefersFlipped(toBase: number | null): boolean {
  return toBase !== null && toBase >= 1;
}

/**
 * The line under a new unit's rate: how it relates to another unit of the type ("So 1 juz = 2
 * hizb"), or, with nothing else to relate it to, what it converts to.
 */
export function newUnitHint(
  newName: string,
  newToBase: number,
  units: readonly CategoryUnit[],
  referenceName: string,
): string {
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const other = units.find(
    (u) => u.to_base !== null && !same(u.name, referenceName) && !same(u.name, newName),
  );
  const draft: CategoryUnit = {
    id: 'new',
    name: newName,
    to_base: newToBase,
    is_main: false,
    sort_order: 0,
  };
  const label = other ? rateLabel(draft, other) : null;
  return label
    ? `So ${label}. Logs in any of these units convert automatically.`
    : `Logs in ${newName} convert to ${referenceName} automatically.`;
}
