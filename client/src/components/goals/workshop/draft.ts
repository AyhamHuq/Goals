import { addDays, addMonths, endOfMonth, format, parseISO, startOfMonth } from 'date-fns';
import type { CreateGoalInput } from '../../../api/goals';
import type { FrequencyType, Goal, GoalType } from '../../../types';
import { isMonthGoal } from '../../../utils/goalPlan';
import { parsePositive } from '../../../utils/unitRates';
import { unitFor } from '../../../utils/units';
import { DetailsState, SelectedType, emptyDetails } from '../goalFormState';
import { TypeDraft, emptyDraft } from '../typeDraft';
import { BareGoal, ScheduleDraft, newScheduleDraft, savedSchedule } from './schedule/scheduleDraft';

/* Everything the goal workshop holds, and what it sends. */

export type Selection = { kind: 'none' } | { kind: 'existing'; id: string } | { kind: 'proposed' };

export type WhenKind = 'month' | 'next' | 'months' | 'season' | 'own';

/** One whole calendar month: this one or the next. */
export const isOneMonth = (kind: WhenKind) => kind === 'month' || kind === 'next';

/** A season as chosen: its dates are the goal's. */
export interface ChosenSeason {
  id: string;
  start: string;
  end: string;
}

export interface WhenState {
  kind: WhenKind;
  /** "My own dates", YYYY-MM-DD */
  start: string;
  /** "My own dates" and "Several months" */
  end: string;
  /** Where "Several months" starts, and the starts it offers */
  monthsStart: string;
  starts: string[];
  /** The last season picked, or the goal's own */
  season: ChosenSeason | null;
}

export interface GoalDraft {
  selection: Selection;
  proposal: TypeDraft;
  when: WhenState;
  details: DetailsState;
  schedule: ScheduleDraft;
}

const iso = (date: Date) => format(date, 'yyyy-MM-dd');
const monthEndOf = (day: string) => iso(endOfMonth(parseISO(day)));

/** Past this day of the month, a longer goal is taken to start with the next one. */
const NEARLY_OVER = 20;

/** The starts "Several months" offers: this month's 1st in its first week, else today, and the next 1st. */
export function startChoices(today: string): string[] {
  const now = Number(today.slice(8)) <= 7 ? `${today.slice(0, 7)}-01` : today;
  return [now, iso(startOfMonth(addMonths(parseISO(today), 1)))];
}

/** The kind of dates a goal has: "Several months" when that is where they could have been picked. */
function kindOf({ start_date, end_date, season_id }: Goal): WhenKind {
  if (season_id) return 'season';
  if (isMonthGoal({ start_date, end_date })) return 'month';
  return endChoices(start_date).includes(end_date) ? 'months' : 'own';
}

export function newDraft(today: string, goal?: Goal): GoalDraft {
  const end = goal?.end_date ?? monthEndOf(today);
  const [now, next] = startChoices(today);
  const start = goal?.start_date ?? now;
  return {
    selection: goal?.category_id ? { kind: 'existing', id: goal.category_id } : { kind: 'none' },
    proposal: emptyDraft(),
    when: {
      kind: goal ? kindOf(goal) : 'month',
      start,
      end,
      monthsStart: goal?.start_date ?? (Number(today.slice(8)) > NEARLY_OVER ? next : now),
      starts: [...new Set([...(goal ? [goal.start_date] : []), now, next])].sort(),
      season: goal?.season_id ? { id: goal.season_id, start, end } : null,
    },
    details: goal
      ? {
          ...emptyDetails,
          title: goal.title,
          frequency: goal.frequency_type,
          target: String(goal.target_value),
          start: goal.start_value != null ? String(goal.start_value) : '',
          unit: goal.unit,
        }
      : emptyDetails,
    schedule: newScheduleDraft(goal?.schedule),
  };
}

/** The first and last day the draft's goal runs. `periodKey` is the month being viewed. */
export function draftRange(draft: GoalDraft, periodKey: string): { start: string; end: string } {
  const { kind, start, end, monthsStart, season } = draft.when;
  if (kind === 'season' && season) return { start: season.start, end: season.end };
  if (isOneMonth(kind)) {
    const first = iso(addMonths(parseISO(`${periodKey}-01`), kind === 'next' ? 1 : 0));
    return { start: first, end: monthEndOf(first) };
  }
  return { start: kind === 'months' ? monthsStart : start, end };
}

/**
 * What "My own dates" opens with: the dates already chosen, except that a new goal does not start on
 * a 1st that is weeks behind.
 */
export function ownDates(draft: GoalDraft, periodKey: string, today: string): { start: string; end: string } {
  const range = draftRange(draft, periodKey);
  const thisMonth = draft.when.kind === 'month' && periodKey === today.slice(0, 7);
  return thisMonth && draft.when.start.slice(0, 7) === periodKey ? { ...range, start: draft.when.start } : range;
}

/** The end dates "Several months" offers from its start: the next two month ends, the half year and the year. */
export function endChoices(start: string): string[] {
  const date = parseISO(start);
  const thisMonthEnd = monthEndOf(start);
  const year = date.getFullYear();
  const later = (days: string[]) => days.find((d) => d > thisMonthEnd) as string;
  return [
    ...new Set([
      iso(endOfMonth(addMonths(date, 1))),
      iso(endOfMonth(addMonths(date, 2))),
      later([`${year}-06-30`, `${year}-12-31`, `${year + 1}-06-30`]),
      later([`${year}-12-31`, `${year + 1}-12-31`]),
    ]),
  ].sort();
}

/** The server takes goals of up to five years. */
export function datesProblem(start: string, end: string): string | undefined {
  if (!start || !end) return 'Choose a start and an end date.';
  if (end < start) return 'The end date is before the start date.';
  if (end > iso(addDays(addMonths(parseISO(start), 60), -1)))
    return 'A goal can run for up to 5 years.';
  return undefined;
}

const MAX_MONTHS = 12;

/** The months ('YYYY-MM') a range of days touches, the first year of them at most. */
export function monthsIn(start: string, end: string): string[] {
  const months: string[] = [];
  let day = parseISO(`${start.slice(0, 7)}-01`);
  while (months.length < MAX_MONTHS && iso(day) <= end) {
    months.push(format(day, 'yyyy-MM'));
    day = addMonths(day, 1);
  }
  return months;
}

/** "Mar 31", with the year when `withYear`. */
export const dayLabel = (day: string, withYear = false) =>
  format(parseISO(day), withYear ? 'MMM d, yyyy' : 'MMM d');

/** "Jan 1 to 31", "Jan 1 to Mar 31", "Dec 1, 2026 to Feb 28, 2027". */
export function datesLabel(start: string, end: string): string {
  if (start === end) return dayLabel(start);
  const years = start.slice(0, 4) !== end.slice(0, 4);
  const sameMonth = start.slice(0, 7) === end.slice(0, 7);
  const to = sameMonth ? String(Number(end.slice(8))) : dayLabel(end, years);
  return `${dayLabel(start, years)} to ${to}`;
}

/** The goal the draft describes, without its schedule; null until the amounts are filled in. */
export function draftGoal(draft: GoalDraft, goalType: GoalType, periodKey: string): BareGoal | null {
  const measurement = goalType === 'measurement';
  const target = parsePositive(draft.details.target);
  const start = parsePositive(draft.details.start);
  const range = draftRange(draft, periodKey);
  if (target === null || (measurement && start === null) || datesProblem(range.start, range.end)) return null;
  return {
    start_date: range.start,
    end_date: range.end,
    frequency_type: measurement ? 'total' : draft.details.frequency,
    goal_type: goalType,
    target_value: target,
    start_value: measurement ? start : null,
  };
}

const PER: Record<FrequencyType, string> = { total: '', daily: ' a day', weekly: ' a week' };

/** "600 pages", "20 pages a day", "158 to 150 lbs"; null while it is not filled in. */
export function amountSummary(type: SelectedType, details: DetailsState, unit: string): string | null {
  const target = parsePositive(details.target);
  if (target === null) return null;
  if (type.goal_type === 'measurement') {
    const start = parsePositive(details.start);
    return start === null ? null : `${start} to ${target} ${unitFor(target, unit)}`;
  }
  return `${target} ${unitFor(target, unit)}${PER[details.frequency]}`;
}

export interface PayloadContext {
  userId: string;
  categoryId: string;
  unit: string;
  goalType: GoalType;
  periodKey: string;
  /** The goal being edited */
  editing?: Goal;
}

/**
 * What to POST for a new goal, or PUT for an edited one. A new goal for one month names the month,
 * a goal on a season names the season (never with dates), anything else sends its dates, and an
 * edit sends them only when they changed.
 */
export function draftToPayload(draft: GoalDraft, context: PayloadContext): CreateGoalInput {
  const { userId, categoryId, unit, goalType, periodKey, editing } = context;
  const measurement = goalType === 'measurement';
  const { start, end } = draftRange(draft, periodKey);
  let dates: Pick<CreateGoalInput, 'period_key' | 'start_date' | 'end_date' | 'season_id'> = {
    start_date: start,
    end_date: end,
  };
  const { season } = draft.when;
  if (draft.when.kind === 'season' && season) {
    dates = editing?.season_id === season.id ? {} : { season_id: season.id };
  } else if (editing) {
    if (start === editing.start_date && end === editing.end_date) dates = {};
    // Off its season, also when it keeps the same days
    if (editing.season_id) dates.season_id = null;
  } else if (isOneMonth(draft.when.kind)) {
    dates = { period_key: start.slice(0, 7) };
  }
  const plan = draftGoal(draft, goalType, periodKey);
  const schedule = plan ? savedSchedule(draft.schedule, plan) : null;
  return {
    user_id: userId,
    category_id: categoryId,
    ...dates,
    title: draft.details.title.trim(),
    target_value: Number(draft.details.target),
    unit,
    frequency_type: measurement ? 'total' : draft.details.frequency,
    goal_type: goalType,
    ...(measurement && { start_value: Number(draft.details.start) }),
    // An edit sends it whenever there is or was one, so what is on screen is what is kept
    ...((schedule || editing?.schedule) && { schedule }),
  };
}
