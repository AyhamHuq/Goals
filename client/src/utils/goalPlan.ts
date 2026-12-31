/*
 * The plan behind a goal: where it should be on any day between its start and end date, and how
 * much of it is done. Pure: no imports, no clock, no database. Dates are 'YYYY-MM-DD' strings and
 * both ends are inclusive.
 *
 * This file exists twice, byte for byte: server/src/services/goalPlan.ts and
 * client/src/utils/goalPlan.ts, so a preview in the app, a card and a notification can never
 * disagree. Change both; goalPlan.sync.test.ts fails when they differ.
 */

/** A turning point of a latest-reading goal: reach `reading` by the end of `until`. */
export interface GoalPhase {
  until: string;
  reading: number;
}

/** How a goal's work is spread over its dates. A goal without one (null) is steady. */
export interface GoalSchedule {
  /** The slider: 0 is steady, 1 is aggressive (most of the work early) */
  front_load: number;
  /** Days to work on, 0 = Sunday; null = every day. Any other day is a rest day. */
  weekdays: number[] | null;
  /** 'YYYY-MM' -> amount, for `total` goals; replaces the slider */
  month_amounts: Record<string, number> | null;
  /** Dates off, inclusive */
  days_off: { from: string; to: string }[];
  /** Latest-reading goals only: turning points before the target, in date order */
  phases: GoalPhase[];
}

/** The fields of a goal the plan depends on, named as the API names them. */
export interface PlanGoal {
  start_date: string;
  end_date: string;
  frequency_type: 'total' | 'daily' | 'weekly';
  goal_type: 'accumulation' | 'measurement';
  target_value: number;
  start_value: number | null;
  schedule: GoalSchedule | null;
}

export interface GoalPace {
  /** Share of the whole goal that is done; can pass 100 */
  percentage: number;
  /** Where the goal should be by the end of the day; null when there is no pace */
  expected: number | null;
  onTrack: boolean | null;
}

/** The part of a latest-reading goal that a day falls in. A goal without turning points has one. */
export interface PhaseInfo {
  /** 0-based */
  index: number;
  count: number;
  from_date: string;
  until: string;
  from: number;
  to: number;
  /** 1 when readings should rise, -1 when they should fall, 0 when they should hold */
  direction: 1 | -1 | 0;
}

export interface MonthShare {
  /** The first and last day of the goal inside the month */
  from: string;
  to: string;
  /** Accumulation: the amount planned in the month. Latest reading: the reading planned for `to`. */
  planned: number;
}

export interface MonthProgress {
  /** See MonthShare.planned */
  planned: number;
  /** Accumulation: the amount logged in the month. Latest reading: the latest reading. */
  done: number;
  /** Share of the month's part that is done; null when nothing was planned in the month */
  percentage: number | null;
}

// ── Dates ───────────────────────────────────────────────────────────────────

const DAY_MS = 86_400_000;

/** Days since 1970-01-01 (a Thursday). */
function dayNumber(date: string): number {
  return Math.round(Date.parse(`${date.slice(0, 10)}T00:00:00Z`) / DAY_MS);
}

function dayString(n: number): string {
  return new Date(n * DAY_MS).toISOString().slice(0, 10);
}

function weekdayOf(n: number): number {
  return (((n + 4) % 7) + 7) % 7;
}

function lastDayOfMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

function clampDay(goal: PlanGoal, day: string): string {
  if (day < goal.start_date) return goal.start_date;
  return day > goal.end_date ? goal.end_date : day;
}

/** How many days the goal runs, first and last included. */
export function goalLength(goal: Pick<PlanGoal, 'start_date' | 'end_date'>): number {
  return Math.max(dayNumber(goal.end_date) - dayNumber(goal.start_date) + 1, 1);
}

/** Which day of the goal `day` is (1 on the first), clamped into its dates. */
export function dayOfGoal(goal: Pick<PlanGoal, 'start_date' | 'end_date'>, day: string): number {
  return Math.min(Math.max(dayNumber(day) - dayNumber(goal.start_date) + 1, 1), goalLength(goal));
}

/** True for a goal that runs from the 1st to the last day of one month. */
export function isMonthGoal(goal: Pick<PlanGoal, 'start_date' | 'end_date'>): boolean {
  return goal.start_date.slice(8) === '01' && goal.end_date === lastDayOfMonth(goal.start_date.slice(0, 7));
}

// ── Which days count ────────────────────────────────────────────────────────

function inDaysOff(schedule: GoalSchedule | null, date: string): boolean {
  return !!schedule?.days_off.some((o) => date >= o.from && date <= o.to);
}

/** The weekdays that count, or null for all seven. Latest-reading goals have no weekdays. */
function workWeekdays(goal: PlanGoal): number[] | null {
  const days = goal.goal_type === 'measurement' ? null : goal.schedule?.weekdays;
  return days && days.length > 0 && days.length < 7 ? days : null;
}

/** Whether each day from `from` to `to` (day numbers) is worked on. If none is, all are. */
function workDays(goal: PlanGoal, from: number, to: number): boolean[] {
  const weekdays = workWeekdays(goal);
  const hasDaysOff = !!goal.schedule?.days_off.length;
  const days: boolean[] = [];
  for (let n = from; n <= to; n++) {
    const off = hasDaysOff && inDaysOff(goal.schedule, dayString(n));
    days.push(!off && (!weekdays || weekdays.includes(weekdayOf(n))));
  }
  return days.some(Boolean) ? days : days.map(() => true);
}

/** Day weights sliding from 1 + front on the first day to 1 - front on the last; 0 when not worked on. */
function slidingWeights(work: boolean[], front: number): number[] {
  const f = Math.min(Math.max(front, 0), 1);
  // Whole numbers when steady, so the shares are exact fractions of the days
  return work.map((on, i) => (on ? 1 + f - 2 * f * ((i + 0.5) / work.length) : 0));
}

/** Weights that give each month its own amount, spread evenly over the month's working days. */
function monthWeights(goal: PlanGoal, amounts: Record<string, number>): number[] | null {
  const from = dayNumber(goal.start_date);
  const to = dayNumber(goal.end_date);
  const weights: number[] = [];
  let sum = 0;
  for (let n = from; n <= to; ) {
    const month = dayString(n).slice(0, 7);
    const last = Math.min(dayNumber(lastDayOfMonth(month)), to);
    const amount = Math.max(amounts[month] ?? 0, 0);
    const work = workDays(goal, n, last);
    const count = work.filter(Boolean).length;
    for (const on of work) weights.push(on ? amount / count : 0);
    sum += amount;
    n = last + 1;
  }
  return sum > 0 ? weights : null;
}

/** One weight per day of an accumulation goal. */
function dayWeights(goal: PlanGoal): number[] {
  const total = goal.frequency_type === 'total';
  if (total && goal.schedule?.month_amounts) {
    const weights = monthWeights(goal, goal.schedule.month_amounts);
    if (weights) return weights;
  }
  const work = workDays(goal, dayNumber(goal.start_date), dayNumber(goal.end_date));
  return slidingWeights(work, total ? (goal.schedule?.front_load ?? 0) : 0);
}

const sum = (values: number[], count = values.length): number => {
  let s = 0;
  for (let i = 0; i < count; i++) s += values[i];
  return s;
};

/** A day the schedule leaves free: not one of its weekdays, or a date off. */
export function isRestDay(goal: PlanGoal, day: string): boolean {
  if (!goal.schedule || day < goal.start_date || day > goal.end_date) return false;
  const i = dayNumber(day) - dayNumber(goal.start_date);
  return !workDays(goal, dayNumber(goal.start_date), dayNumber(goal.end_date))[i];
}

/** How many days from `from` to `to`, both included, are worked on. Days outside the goal are not counted. */
export function workDaysBetween(goal: PlanGoal, from: string, to: string): number {
  const first = dayNumber(goal.start_date);
  const work = workDays(goal, first, dayNumber(goal.end_date));
  let count = 0;
  for (let i = Math.max(dayNumber(from) - first, 0); i <= Math.min(dayNumber(to) - first, work.length - 1); i++) {
    if (work[i]) count++;
  }
  return count;
}

/** The first working day after `day`, or null when none is left. */
export function nextWorkDay(goal: PlanGoal, day: string): string | null {
  const first = dayNumber(goal.start_date);
  const work = workDays(goal, first, dayNumber(goal.end_date));
  for (let i = Math.max(dayNumber(day) + 1 - first, 0); i < work.length; i++) {
    if (work[i]) return dayString(first + i);
  }
  return null;
}

// ── Latest-reading goals: a path of straight parts ──────────────────────────

function pathOf(goal: PlanGoal): PhaseInfo[] {
  if (goal.goal_type !== 'measurement' || goal.start_value === null) return [];
  const stops: GoalPhase[] = [];
  let last = goal.start_date;
  for (const p of [...(goal.schedule?.phases ?? [])].sort((a, b) => (a.until < b.until ? -1 : 1))) {
    // Turning points outside the goal's dates (a season that moved) are skipped
    const fits = stops.length === 0 ? p.until >= last : p.until > last;
    if (!fits || p.until >= goal.end_date) continue;
    stops.push(p);
    last = p.until;
  }
  stops.push({ until: goal.end_date, reading: goal.target_value });

  let from = goal.start_value;
  let fromDate = goal.start_date;
  return stops.map((stop, index) => {
    const part: PhaseInfo = {
      index,
      count: stops.length,
      from_date: fromDate,
      until: stop.until,
      from,
      to: stop.reading,
      direction: stop.reading > from ? 1 : stop.reading < from ? -1 : 0,
    };
    from = stop.reading;
    fromDate = dayString(dayNumber(stop.until) + 1);
    return part;
  });
}

/** The part of a latest-reading goal `day` falls in (clamped into its dates); null for other goals. */
export function phaseOn(goal: PlanGoal, day: string): PhaseInfo | null {
  const d = clampDay(goal, day);
  return pathOf(goal).find((p) => d <= p.until) ?? null;
}

/** The planned reading at the end of each day of one part. */
function phaseReadings(goal: PlanGoal, part: PhaseInfo): number[] {
  const work = workDays(goal, dayNumber(part.from_date), dayNumber(part.until));
  const weights = slidingWeights(work, goal.schedule?.front_load ?? 0);
  const total = sum(weights);
  let soFar = 0;
  return weights.map((w) => {
    soFar += w;
    return part.from + (part.to - part.from) * (soFar / total);
  });
}

/** Distance covered along the path by reading `current` on `day`. */
function pathDone(goal: PlanGoal, current: number, day: string): number {
  const path = pathOf(goal);
  const now = phaseOn(goal, day);
  if (!now) return 0;
  let done = 0;
  for (const p of path.slice(0, now.index)) done += Math.abs(p.to - p.from);
  // A reading that moved the wrong way is no progress; only the last part may run past its end
  const moved = Math.max((current - now.from) * now.direction, 0);
  return done + (now.index === path.length - 1 ? moved : Math.min(moved, Math.abs(now.to - now.from)));
}

function pathLength(goal: PlanGoal): number {
  return pathOf(goal).reduce((s, p) => s + Math.abs(p.to - p.from), 0);
}

// ── The plan ────────────────────────────────────────────────────────────────

/** The whole target in the goal's unit (a daily goal's days added up); the target of a reading goal. */
export function planTotal(goal: PlanGoal): number {
  if (goal.goal_type === 'measurement' || goal.frequency_type === 'total') return goal.target_value;
  const days = sum(dayWeights(goal));
  if (goal.frequency_type === 'daily') return goal.target_value * days;
  // A steady weekly goal over one month has always counted a started week as a whole one
  const weeks = days / (workWeekdays(goal)?.length ?? 7);
  const steady = !workWeekdays(goal) && !goal.schedule?.days_off.length;
  return goal.target_value * (isMonthGoal(goal) && steady ? Math.ceil(weeks) : weeks);
}

/**
 * Where the goal should be at the end of each of its days, starting with its first. For a chart;
 * use plannedBy for one day.
 */
export function planCurve(goal: PlanGoal): number[] {
  if (goal.goal_type === 'measurement') return pathOf(goal).flatMap((p) => phaseReadings(goal, p));
  const weights = dayWeights(goal);
  const total = sum(weights);
  let soFar = 0;
  return weights.map((w) => {
    soFar += w;
    if (goal.frequency_type === 'daily') return goal.target_value * soFar;
    if (goal.frequency_type === 'weekly') return goal.target_value * (soFar / (workWeekdays(goal)?.length ?? 7));
    return goal.target_value * (soFar / total);
  });
}

/**
 * Where the goal should be by the end of `day`: an amount, or a reading. Before the first day that
 * is 0 (or the start reading), after the last day the whole target. Null for a reading goal
 * without a start reading.
 */
export function plannedBy(goal: PlanGoal, day: string): number | null {
  const noStart = goal.goal_type === 'measurement' && goal.start_value === null;
  if (noStart) return null;
  if (day < goal.start_date) return goal.goal_type === 'measurement' ? goal.start_value : 0;
  const curve = planCurve(goal);
  return curve[dayOfGoal(goal, day) - 1];
}

/** The amount planned for `day` itself (a change in reading for a reading goal); 0 on a rest day. */
export function plannedOn(goal: PlanGoal, day: string): number {
  if (day < goal.start_date || day > goal.end_date) return 0;
  const to = plannedBy(goal, day);
  const from = plannedBy(goal, dayString(dayNumber(day) - 1));
  return to === null || from === null ? 0 : to - from;
}

/** Share of the whole goal that is done, 0 and up (it can pass 100). */
export function progressOf(goal: PlanGoal, current: number, day: string): number {
  if (goal.goal_type === 'measurement') {
    const length = pathLength(goal);
    return length === 0 ? 0 : (pathDone(goal, current, day) / length) * 100;
  }
  const total = planTotal(goal);
  return total === 0 ? 0 : (current / total) * 100;
}

const round2 = (n: number): number => Math.round(n * 100) / 100;
/** Readings keep four decimals: two of a pound are 35 calories. */
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** Readings worked out from logged changes are stored rounded: right on the plan must not read as behind. */
const READING_SLACK = 0.0001;

/** Progress and pace for `current` (the amount so far, or the latest reading) on `day`. */
export function paceOf(goal: PlanGoal, current: number, day: string): GoalPace {
  const percentage = progressOf(goal, current, day);
  // The first day counts from the start of the goal: a goal that has not begun reads as day 1
  const expected = plannedBy(goal, clampDay(goal, day));
  if (goal.goal_type === 'measurement') {
    const phase = phaseOn(goal, day);
    if (expected === null || !phase || pathLength(goal) === 0) return { percentage, expected: null, onTrack: null };
    if (phase.direction === 0) return { percentage, expected: round4(expected), onTrack: null };
    const onTrack = (current - expected) * phase.direction >= -READING_SLACK;
    return { percentage, expected: round4(expected), onTrack };
  }
  const shown = goal.frequency_type === 'total' ? round2(expected!) : expected!;
  return { percentage, expected: shown, onTrack: current >= expected! };
}

// ── One month of a longer goal ──────────────────────────────────────────────

/** The part of the goal planned inside `month` ('YYYY-MM'), or null when it does not run in it. */
export function monthShare(goal: PlanGoal, month: string): MonthShare | null {
  const first = `${month}-01`;
  const last = lastDayOfMonth(month);
  if (goal.end_date < first || goal.start_date > last) return null;
  const from = goal.start_date > first ? goal.start_date : first;
  const to = goal.end_date < last ? goal.end_date : last;
  const end = plannedBy(goal, to);
  if (end === null) return null;
  if (goal.goal_type === 'measurement') return { from, to, planned: end };
  if (isMonthGoal(goal)) return { from, to, planned: planTotal(goal) };
  return { from, to, planned: end - plannedBy(goal, dayString(dayNumber(from) - 1))! };
}

/**
 * How a goal is doing on its share of `month`. `before` is where it stood when the month began and
 * `now` where it stands on `day` (both the amount so far, or the latest reading; `before` is 0 or
 * the start reading for a goal that starts in the month). A goal that is already complete has done
 * its share of every month that is left.
 */
export function monthProgress(
  goal: PlanGoal,
  month: string,
  before: number,
  now: number,
  day: string,
): MonthProgress | null {
  const share = monthShare(goal, month);
  if (!share) return null;
  const viewed = day < share.from ? share.from : day > share.to ? share.to : day;
  const complete = progressOf(goal, now, viewed) >= 100;

  if (goal.goal_type === 'measurement') {
    const eve = dayString(dayNumber(share.from) - 1);
    const started = share.from > goal.start_date;
    const plannedMove =
      pathDone(goal, share.planned, share.to) - (started ? pathDone(goal, plannedBy(goal, eve)!, eve) : 0);
    const moved = pathDone(goal, now, viewed) - (started ? pathDone(goal, before, eve) : 0);
    const percentage = complete ? 100 : plannedMove > 1e-9 ? Math.max((moved / plannedMove) * 100, 0) : null;
    return { planned: round2(share.planned), done: now, percentage };
  }

  const done = now - before;
  const percentage = share.planned > 1e-9 ? (done / share.planned) * 100 : null;
  return {
    planned: round2(share.planned),
    done: round2(done),
    percentage: percentage === null ? null : complete ? Math.max(percentage, 100) : percentage,
  };
}
