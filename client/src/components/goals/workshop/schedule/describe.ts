import { format, parseISO } from 'date-fns';
import type { RecentPace } from '../../../../api/goals';
import { PlanGoal, isMonthGoal, isRestDay, phaseOn, plannedOn } from '../../../../utils/goalPlan';
import { unitFor } from '../../../../utils/units';

/* The words for a schedule. Every number comes from goalPlan. */

const round1 = (n: number) => Math.round(n * 10) / 10;
/** Whole from ten up, one decimal below. */
const amount = (n: number) => (n >= 9.5 ? Math.round(n) : round1(n));

/** The slider's position in words. */
export function sliderName(frontLoad: number): string {
  if (frontLoad < 0.05) return 'Steady';
  if (frontLoad < 0.35) return 'A little early';
  return frontLoad < 0.75 ? 'Front-loaded' : 'Aggressive';
}

const addDay = (day: string, n = 1) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** What each day that is worked on asks for, first to last. */
export function workingAmounts(goal: PlanGoal): number[] {
  const amounts: number[] = [];
  for (let day = goal.start_date; day <= goal.end_date; day = addDay(day)) {
    if (!isRestDay(goal, day)) amounts.push(plannedOn(goal, day));
  }
  return amounts;
}

const shortDay = (day: string) => format(parseISO(day), 'MMM d');

/** The turning points a reading goal keeps, with the reading each part heads for. */
function parts(goal: PlanGoal) {
  const list = [];
  for (let day = goal.start_date; day <= goal.end_date; ) {
    const phase = phaseOn(goal, day);
    if (!phase) break;
    list.push(phase);
    day = addDay(phase.until);
  }
  return list;
}

/** "Down to 150, then up to 160", or "Straight to 160". */
function pathTitle(goal: PlanGoal): string {
  const list = parts(goal);
  if (list.length < 2) return `Straight to ${goal.target_value}`;
  const text = list.map((p) => `${p.direction < 0 ? 'down' : 'up'} to ${p.to}`).join(', then ');
  return text[0].toUpperCase() + text.slice(1);
}

export interface ScheduleWords {
  name: string;
  line: string;
}

/** What the schedule is called, and what it asks of a day. */
export function scheduleWords(goal: PlanGoal, unit: string): ScheduleWords {
  const schedule = goal.schedule;
  const front = schedule?.front_load ?? 0;
  const daysOff = schedule?.days_off.length ?? 0;

  if (goal.goal_type === 'measurement') {
    const turns = parts(goal).length > 1;
    const line = front < 0.05 ? 'The same change every week' : `More change early${turns ? ' in each part' : ''}`;
    return { name: pathTitle(goal), line };
  }

  const days = schedule?.weekdays?.length ?? 7;
  if (goal.frequency_type !== 'total') {
    const per = goal.frequency_type === 'daily' ? (days === 7 ? 'a day' : 'on each of them') : 'a week';
    const off = daysOff === 0 ? '' : `, ${daysOff === 1 ? 'some' : 'several'} dates off`;
    return {
      name: days === 7 ? 'Every day' : `${days} ${days === 1 ? 'day' : 'days'} a week`,
      line: `${goal.target_value} ${unitFor(goal.target_value, unit)} ${per}${off}`,
    };
  }

  if (schedule?.month_amounts) {
    const line = `Amounts set by you${days === 7 ? '' : `, on ${days} ${days === 1 ? 'day' : 'days'} a week`}`;
    return { name: 'Month by month', line };
  }

  const amounts = workingAmounts(goal);
  const first = amounts[0] ?? 0;
  const last = amounts[amounts.length - 1] ?? 0;
  const when = days === 7 ? 'a day' : `on each of your ${days} ${days === 1 ? 'day' : 'days'}`;
  let line: string;
  if (front < 0.05) line = `${amount(first)} ${unitFor(amount(first), unit)} ${when}`;
  else {
    const ending = last < 0.5 ? 'almost none by the end' : `easing to ${amount(last)}`;
    line = `${amount(first)} ${unitFor(amount(first), unit)} ${when} at first, ${ending}`;
  }
  return { name: sliderName(front), line };
}

/** The review step's line under the schedule's name. */
export function reviewDetail(goal: PlanGoal, unit: string): string {
  const { line } = scheduleWords(goal, unit);
  if (goal.goal_type !== 'measurement') return line;
  const turns = parts(goal).slice(0, -1);
  const front = sliderName(goal.schedule?.front_load ?? 0);
  return turns.length === 0 ? front : `${front}, turning on ${turns.map((p) => shortDay(p.until)).join(' and ')}`;
}

/** The hardest stretch of a total goal next to what I have been doing. Null without an average. */
export function averageNote(
  goal: PlanGoal,
  unit: string,
  average: RecentPace | undefined,
  /** The goal's unit in the type's main unit; null when it has no rate */
  toBase: number | null,
): { tone: 'ok' | 'over'; text: string } | null {
  if (goal.goal_type === 'measurement' || goal.frequency_type !== 'total') return null;
  if (isMonthGoal(goal) && !goal.schedule) return null;
  if (average?.per_day == null || !toBase) return null;
  const done = round1(average.per_day / toBase);
  const amounts = workingAmounts(goal);
  const peak = amounts.reduce((most, a) => Math.max(most, a), 0);
  if (done <= 0 || peak <= 0) return null;
  if (peak <= done + 0.05) {
    return { tone: 'ok', text: `That fits: you've averaged ${done} ${unitFor(done, unit)} a day.` };
  }
  const which = peak - amounts[0] < 0.05 ? 'first' : 'heaviest';
  return {
    tone: 'over',
    text: `The ${which} weeks ask for ${amount(peak)} ${unitFor(amount(peak), unit)} a day. You've averaged ${done}.`,
  };
}
