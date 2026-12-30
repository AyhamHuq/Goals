import type { CategoryUnit, GoalType, UserGoalSummary } from '../types';
import { unitFor } from './units';

/*
 * Maths and wording for the Family "month as a race" view. Everything here is pure: the server
 * sends each person's daily amounts in a goal type's main unit, and the view converts, sums and
 * words them. Amounts are always compared in the type's units, never as a share of a target.
 */

/** A number as shown in the race: whole from 100 up, one decimal below, no trailing ".0". */
export function fmt(v: number): string {
  const r = Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 10) / 10;
  return String(r === 0 ? 0 : r);
}

/** A main-unit amount in another unit of the type. A unit with no rate is left as is. */
export function toUnit(mainAmount: number, unit: CategoryUnit): number {
  return unit.to_base ? mainAmount / unit.to_base : mainAmount;
}

/** Daily amounts as a running total: the month so far at the end of each day. */
export function runningTotals(daily: number[]): number[] {
  let sum = 0;
  return daily.map((v) => (sum += v));
}

/** Average a day over the last 7 days of the series (fewer at the start of the month). */
export function paceLast7(daily: number[]): number {
  const n = Math.min(7, daily.length);
  if (n === 0) return 0;
  let sum = 0;
  for (let i = daily.length - n; i < daily.length; i++) sum += daily[i];
  return sum / n;
}

/** The grid step for four steps up to `max`: 1, 2, 2.5, 5 or 10 times a power of ten. */
export function niceStep(max: number): number {
  const raw = max / 4;
  if (!(raw > 0)) return 1;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  return [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= raw - raw * 1e-9) ?? 10 * mag;
}

/** Grid values in nice steps, with room below zero for negative progress. */
export function gridLines(dataMax: number, dataMin = 0): { step: number; min: number; max: number; values: number[] } {
  const step = niceStep(dataMax - dataMin);
  const first = Math.floor(dataMin / step);
  const last = dataMin < 0 ? Math.ceil(dataMax / step) : 4;
  const values = Array.from({ length: last - first + 1 }, (_, i) =>
    parseFloat(((first + i) * step).toPrecision(12)),
  );
  return { step, min: values[0], max: values[values.length - 1], values };
}

/**
 * Where to draw each line-end label so they do not overlap: at least `gap` apart, kept between
 * `min` and `max`, as close to where each wants to be as that allows. Returns positions in the
 * order `desired` was given.
 */
export function placeEndLabels(desired: number[], gap: number, min: number, max: number): number[] {
  const order = desired.map((y, i) => i).sort((a, b) => desired[a] - desired[b] || a - b);
  const pos = order.map((i) => Math.max(min, Math.min(max, desired[i])));
  for (let k = 1; k < pos.length; k++) pos[k] = Math.max(pos[k], pos[k - 1] + gap);
  if (pos.length > 0 && pos[pos.length - 1] > max) {
    pos[pos.length - 1] = max;
    for (let k = pos.length - 2; k >= 0; k--) pos[k] = Math.min(pos[k], pos[k + 1] - gap);
  }
  const out = new Array<number>(desired.length);
  order.forEach((idx, k) => {
    out[idx] = Math.max(min, pos[k]);
  });
  return out;
}

const ORDINAL_SUFFIX = ['th', 'st', 'nd', 'rd'];
function ordinal(n: number): string {
  const v = n % 100;
  return `${n}${ORDINAL_SUFFIX[(v - 20) % 10] ?? ORDINAL_SUFFIX[v] ?? ORDINAL_SUFFIX[0]}`;
}

function nameList(names: string[]): string {
  if (names.length <= 2) return names.join(' and ');
  return `${names[0]} and ${names.length - 1} others`;
}

export interface RaceStanding {
  name: string;
  total: number;
  isMe: boolean;
}

/**
 * The sentence above the chart: where you stand, and how far from the person ahead.
 * Amounts that print the same count as level.
 */
export function headline(standings: RaceStanding[], unitName: string): string {
  if (standings.length === 0) return '';
  const shown = (v: number) => Number(fmt(v));
  const sorted = [...standings].sort((a, b) => b.total - a.total);
  const me = sorted.find((s) => s.isMe);
  if (!me) return `${sorted[0].name} leads with ${fmt(sorted[0].total)} ${unitName}`;

  const mine = shown(me.total);
  const ahead = sorted.filter((s) => shown(s.total) > mine);
  const level = sorted.filter((s) => s !== me && shown(s.total) === mine);
  const place = ahead.length + 1;

  if (level.length > 0) return `You are level with ${nameList(level.map((s) => s.name))} for ${ordinal(place)}`;
  if (place === 1) {
    const second = sorted[1];
    return second ? `You lead by ${fmt(me.total - second.total)} ${unitName}` : `You lead with ${fmt(me.total)} ${unitName}`;
  }
  const next = ahead[ahead.length - 1];
  return `You are ${ordinal(place)}, ${fmt(next.total - me.total)} ${unitName} behind ${next.name}`;
}

const cleanNumber = (n: number) => parseFloat(n.toPrecision(10));

/**
 * What a unit is worth, for the unit picker and the footnote: "Main unit", or "1 juz = 20 pages"
 * (the bigger unit first, so a unit smaller than the main one reads the other way round).
 * Null for a unit with no rate yet.
 */
export function rateText(unit: CategoryUnit, mainUnit: string): string | null {
  if (unit.to_base === null) return null;
  if (unit.to_base === 1) return 'Main unit';
  const bigger = unit.to_base > 1;
  const n = cleanNumber(bigger ? unit.to_base : 1 / unit.to_base);
  const shown = n >= 100 ? Math.round(n) : cleanNumber(parseFloat(n.toFixed(2)));
  const one = bigger ? unit.name : mainUnit;
  const many = bigger ? mainUnit : unit.name;
  return `1 ${unitFor(1, one)} = ${shown} ${unitFor(shown, many)}`;
}

const joinAnd = (items: string[]) =>
  items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

/**
 * The note under the pace card: entries are converted; the rate when showing a unit other than
 * the main one; and who logs in a unit with no rate yet (left out of the chart). People who
 * share the same units are combined into one sentence.
 */
export function footnote(
  unit: CategoryUnit,
  mainUnit: string,
  unconverted: { name: string; unit: string }[],
  lead = 'Every entry is converted, whatever unit it was logged in.',
): string {
  const parts = [lead];
  if (!unit.is_main && unit.name !== mainUnit) {
    const rate = rateText(unit, mainUnit);
    if (rate) parts.push(`${rate}.`);
  }

  const unitsByPerson = new Map<string, string[]>();
  for (const { name, unit: u } of unconverted) {
    const list = unitsByPerson.get(name) ?? [];
    if (!list.includes(u)) list.push(u);
    unitsByPerson.set(name, list);
  }
  const peopleByUnits = new Map<string, { units: string[]; names: string[] }>();
  for (const [name, units] of unitsByPerson) {
    const key = [...units].sort().join('\n');
    const group = peopleByUnits.get(key) ?? { units, names: [] };
    group.names.push(name);
    peopleByUnits.set(key, group);
  }
  for (const { units, names } of peopleByUnits.values()) {
    const plural = names.length > 1 || names[0] === 'You';
    parts.push(
      `${joinAnd(names)} ${plural ? 'log' : 'logs'} in ${joinAnd(units)}, which ${units.length > 1 ? 'have' : 'has'} no rate yet.`,
    );
  }
  return parts.join(' ');
}

/** A goal type people can be compared in: someone tracks it, in these units. */
export interface RaceType {
  id: string;
  name: string;
  /** Approved units, main first */
  units: CategoryUnit[];
  goalType: GoalType;
  /** People with at least one goal of this type */
  people: number;
}

export type RaceGroupKey = 'mine' | 'others' | 'solo';

export interface RaceTypeGroup {
  key: RaceGroupKey;
  title: string;
  types: RaceType[];
}

const GROUP_TITLES: Record<RaceGroupKey, string> = {
  mine: 'Your goal types',
  others: 'Others in the family',
  solo: 'Nothing to compare yet',
};

/**
 * The goal types in the picker, from the group dashboard's goals: types you track that two or
 * more people do, other types two or more people do, and the rest (one person; not comparable).
 * Each group has the most-tracked first.
 * `query` narrows the list by name; empty groups are dropped.
 */
export function typeGroups(users: UserGoalSummary[], currentUserId: string, query: string): RaceTypeGroup[] {
  const byType = new Map<string, RaceType & { members: Set<string> }>();
  for (const { user, goals, ended } of users) {
    // A goal that ended this month still races in it
    for (const goal of [...goals, ...ended]) {
      if (!goal.category || goal.status !== 'active') continue;
      let entry = byType.get(goal.category.id);
      if (!entry) {
        entry = {
          id: goal.category.id,
          name: goal.category.name,
          units: goal.category.units,
          goalType: goal.goal_type,
          people: 0,
          members: new Set(),
        };
        byType.set(goal.category.id, entry);
      }
      entry.members.add(user.id);
      entry.people = entry.members.size;
    }
  }

  const q = query.trim().toLowerCase();
  const matching = [...byType.values()]
    .filter((t) => !q || t.name.toLowerCase().includes(q))
    .map(({ members, ...type }) => ({ type, mine: members.has(currentUserId) }))
    .sort((a, b) => b.type.people - a.type.people || a.type.name.localeCompare(b.type.name));

  const buckets: Record<RaceGroupKey, RaceType[]> = { mine: [], others: [], solo: [] };
  for (const { type, mine } of matching) {
    buckets[type.people < 2 ? 'solo' : mine ? 'mine' : 'others'].push(type);
  }
  return (['mine', 'others', 'solo'] as RaceGroupKey[])
    .filter((key) => buckets[key].length > 0)
    .map((key) => ({ key, title: GROUP_TITLES[key], types: buckets[key] }));
}

/** The picker row's second line: "3 people · pages + 3 more". */
export function typeSub(type: RaceType): string {
  const people = `${type.people} ${type.people === 1 ? 'person' : 'people'}`;
  const main = type.units[0]?.name;
  if (!main) return people;
  const more = type.units.length - 1;
  return `${people} · ${main}${more > 0 ? ` + ${more} more` : ''}`;
}

/** The type to open on: your most-tracked comparable one, else the most-tracked comparable one. */
export function defaultType(groups: RaceTypeGroup[]): RaceType | undefined {
  return groups.find((g) => g.key === 'mine')?.types[0] ?? groups.find((g) => g.key === 'others')?.types[0];
}
