import type { GoalWithProgress, ProgressEntry } from '../types';
import { convertibleUnits, convertUnit } from '../constants/unitConversions';
import { fmtPlanned, fmtValue } from './frequency';
import { nextWorkDay, phaseOn, plannedOn } from './goalPlan';
import { unitFor } from './units';

/*
 * Latest-reading goals logged as changes: a weight goal in pounds, logged as "500 calories down".
 * The server turns each change into the reading it leads to; these say what was typed and what the
 * plan asks of a day in the same unit.
 */

const WEIGHT_UNITS = /^(lbs?|pounds?|kgs?|kilos?|kilograms?|stones?|st)$/i;

/** What logging a reading is called: "Weigh-in" for a weight. */
export const readingName = (unit: string): string => (WEIGHT_UNITS.test(unit.trim()) ? 'Weigh-in' : 'New reading');

/**
 * The units a reading of the goal can be given or shown in. A weight has a type's other weight units
 * but not its calories: 500 of those are a change, and as a reading would be 0.14 pounds.
 */
export function readingUnits(goal: Pick<GoalWithProgress, 'unit' | 'goal_type' | 'category'>): string[] {
  const units = convertibleUnits(goal.unit, goal.category?.units);
  const weight = goal.goal_type === 'measurement' && WEIGHT_UNITS.test(goal.unit.trim());
  return weight ? units.filter((u) => WEIGHT_UNITS.test(u.trim())) : units;
}

/**
 * The unit the goal's changes are logged in, or null for a goal logged by its readings. One of the
 * recent entries is enough: a weigh-in now and then does not make it a goal logged by weigh-ins.
 */
export function changeUnitOf(goal: Pick<GoalWithProgress, 'goal_type' | 'recent_entries'>): string | null {
  if (goal.goal_type !== 'measurement') return null;
  return goal.recent_entries?.find((e) => e.is_change)?.logged_unit ?? null;
}

/** The unit a first change is offered in: the finest one the goal's unit converts to (calories, not pounds). */
export function firstChangeUnit(goal: Pick<GoalWithProgress, 'unit' | 'category'>): string {
  const units = goal.category?.units;
  const sizes = convertibleUnits(goal.unit, units);
  const size = (u: string) => convertUnit(1, u, goal.unit, units);
  return sizes.reduce((finest, u) => (size(u) < size(finest) ? u : finest), goal.unit);
}

/** What the plan asks of `day` in `unit`, up or (negative) down; on a day off, what the next one asks. */
export function plannedChange(goal: GoalWithProgress, day: string, unit: string): number {
  const next = plannedOn(goal, day) === 0 ? nextWorkDay(goal, day) : day;
  return next ? convertUnit(plannedOn(goal, next), goal.unit, unit, goal.category?.units) : 0;
}

/** Which way a change logged for `day` probably goes: the way the plan is headed. */
export function changeDirection(goal: GoalWithProgress, day: string): 1 | -1 {
  const direction = phaseOn(goal, day)?.direction;
  return direction || (goal.target_value >= goal.current_value ? 1 : -1);
}

/** "500 calories down", "0.5 pounds up", or "No change". */
export function changeText(change: number, unit: string, show: (n: number) => string = fmtValue): string {
  const amount = Math.abs(change);
  if (show(amount) === '0') return 'No change';
  return `${show(amount)} ${unitFor(amount, unit)} ${change < 0 ? 'down' : 'up'}`;
}

/** An entry logged as a change, as it was typed. */
export const entryChangeText = (entry: Pick<ProgressEntry, 'logged_value' | 'logged_unit'>): string =>
  changeText(Number(entry.logged_value), entry.logged_unit!);

/**
 * For a goal logged as changes, how the day stands: "Today: 500 calories down (plan 384)", or before
 * anything is logged "Plan today: 384 calories down". Null for other goals and outside the dates.
 */
export function dayChangeText(goal: GoalWithProgress, day: string, isToday: boolean): string | null {
  const unit = changeUnitOf(goal);
  if (!unit || day < goal.start_date || day > goal.end_date) return null;
  const units = goal.category?.units;
  const planned = convertUnit(plannedOn(goal, day), goal.unit, unit, units);
  const changes = goal.day_entries.filter((e) => e.is_change);
  if (changes.length === 0) {
    return planned === 0 ? null : `Plan ${isToday ? 'today' : 'this day'}: ${changeText(planned, unit, fmtPlanned)}`;
  }
  const logged = changes.reduce((s, e) => s + convertUnit(Number(e.logged_value), e.logged_unit!, unit, units), 0);
  // The plan's direction is only said when the day went the other way
  const against = planned * logged < 0 ? changeText(planned, unit, fmtPlanned) : fmtPlanned(Math.abs(planned));
  const plan = planned === 0 ? '' : ` (plan ${against})`;
  return `${isToday ? 'Today' : 'This day'}: ${changeText(logged, unit, fmtPlanned)}${plan}`;
}
