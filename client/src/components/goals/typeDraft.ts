import type { CategoryUnit, GoalType } from '../../types';
import type { GoalTypeEdits, ProposeGoalTypeInput } from '../../api/categories';
import {
  fmtRate,
  mainRateFromToBase,
  parsePositive,
  prefersFlipped,
  toBaseFromMainRate,
} from '../../utils/unitRates';

/*
 * The editable form of a goal type (name, icon, tracking kind and units with their rates), shared
 * by the "Propose a type" form, an admin's review of a proposal, and Edit on an approved type.
 */

export const MAX_UNITS = 10;

export interface UnitDraft {
  /** Stable React key (an existing unit's id, or a counter for added ones) */
  key: string;
  /** Present for a unit that already exists on the server */
  id?: string;
  name: string;
  isMain: boolean;
  /** The typed n; empty when no rate is set yet */
  rate: string;
  /** false: "1 <main> = n <unit>", true: "1 <unit> = n <main>" */
  flipped: boolean;
  /** The saved rate, shown as "was n" and used to tell what changed */
  was: number | null;
}

export interface TypeDraft {
  name: string;
  icon: string;
  goal_type: GoalType;
  units: UnitDraft[];
}

let counter = 0;
const nextKey = () => `new-${++counter}`;

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function newUnitDraft(): UnitDraft {
  return { key: nextKey(), name: '', isMain: false, rate: '', flipped: false, was: null };
}

/** A blank type: one empty main unit. */
export function emptyDraft(): TypeDraft {
  return {
    name: '',
    icon: 'star',
    goal_type: 'accumulation',
    units: [{ key: nextKey(), name: '', isMain: true, rate: '', flipped: false, was: null }],
  };
}

/** A draft for an existing (or proposed) type. */
export function makeDraft(type: {
  name: string;
  icon: string | null;
  goal_type: GoalType;
  units: readonly CategoryUnit[];
}): TypeDraft {
  return {
    name: type.name,
    icon: type.icon ?? 'star',
    goal_type: type.goal_type,
    units: type.units.map((u) => {
      const flipped = prefersFlipped(u.to_base);
      return {
        key: u.id,
        id: u.id,
        name: u.name,
        isMain: u.is_main,
        rate:
          !u.is_main && u.to_base !== null ? fmtRate(mainRateFromToBase(u.to_base, flipped)) : '',
        flipped,
        was: u.to_base,
      };
    }),
  };
}

export function mainUnit(draft: TypeDraft): UnitDraft {
  return draft.units.find((u) => u.isMain) ?? draft.units[0];
}

/** The unit's rate in storable form (how many main units it is), or null while unset or invalid. */
export function unitToBase(unit: UnitDraft): number | null {
  if (unit.isMain) return 1;
  const n = parsePositive(unit.rate);
  return n === null ? null : toBaseFromMainRate(n, unit.flipped);
}

/** "was 25" next to an edited rate, in the direction the row reads. Null when there was no rate. */
export function wasLabel(unit: UnitDraft): string | null {
  if (unit.was === null || unit.isMain) return null;
  return fmtRate(mainRateFromToBase(unit.was, unit.flipped));
}

/** Has the rate in this row been changed from its saved value? */
export function rateChanged(unit: UnitDraft): boolean {
  if (unit.isMain || unit.id === undefined) return false;
  const now = unitToBase(unit);
  if (now === null) return false;
  if (unit.was === null) return true;
  return Math.abs(now - unit.was) / unit.was > 1e-9;
}

/** The first problem with a draft, worded for the person, or null when it can be saved. */
export function validateDraft(
  draft: TypeDraft,
  { requireRates = false }: { requireRates?: boolean } = {},
): string | null {
  if (!draft.name.trim()) return 'Give the type a name.';
  if (draft.units.length > MAX_UNITS) return `A type can have at most ${MAX_UNITS} units.`;
  const names: string[] = [];
  for (const u of draft.units) {
    if (!u.name.trim())
      return u.isMain ? 'Name the main unit.' : 'Name every unit, or remove the empty one.';
    if (names.some((n) => sameName(n, u.name))) return `${u.name.trim()} is listed twice.`;
    names.push(u.name);
    if (u.isMain) continue;
    if (u.rate.trim() !== '' && parsePositive(u.rate) === null)
      return `Enter a rate above zero for ${u.name.trim()}.`;
    if (u.rate.trim() === '' && (u.id === undefined || requireRates))
      return `Say how ${u.name.trim()} compares to ${mainUnit(draft).name.trim() || 'the main unit'}.`;
  }
  return null;
}

/** What to send to propose the draft as a new type: the main unit first. */
export function proposalPayload(draft: TypeDraft): ProposeGoalTypeInput {
  const main = mainUnit(draft);
  const others = draft.units.filter((u) => u !== main);
  return {
    name: draft.name.trim(),
    icon: draft.icon,
    goal_type: draft.goal_type,
    units: [
      { name: main.name.trim() },
      ...others.map((u) => ({ name: u.name.trim(), to_base: unitToBase(u) as number })),
    ],
  };
}

/** The edits that turn `original` into `draft`, and whether there are any. */
export function draftEdits(
  original: TypeDraft,
  draft: TypeDraft,
): { edits: GoalTypeEdits; changed: boolean } {
  const edits: GoalTypeEdits = {};
  if (draft.name.trim() !== original.name) edits.name = draft.name.trim();
  if (draft.icon !== original.icon) edits.icon = draft.icon;
  if (draft.goal_type !== original.goal_type) edits.goal_type = draft.goal_type;

  const rates = draft.units
    .filter(rateChanged)
    .map((u) => ({ id: u.id as string, to_base: unitToBase(u) as number }));
  if (rates.length > 0) edits.units = rates;

  const added = draft.units
    .filter((u) => u.id === undefined && u.name.trim() !== '')
    .map((u) => ({ name: u.name.trim(), to_base: unitToBase(u) as number }));
  if (added.length > 0) edits.add_units = added;

  return { edits, changed: Object.keys(edits).length > 0 };
}
