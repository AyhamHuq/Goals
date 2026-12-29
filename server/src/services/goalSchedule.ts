/*
 * What a schedule may hold for a goal: the rules it is checked against, and how it is trimmed when
 * the goal it belongs to changes. Pure, like goalPlan.ts, which does the maths.
 *
 * This file exists twice, byte for byte: server/src/services/goalSchedule.ts and
 * client/src/utils/goalSchedule.ts, so the workshop refuses exactly what the server would.
 * Change both; goalSchedule.test.ts fails when they differ.
 */
import type { GoalPhase, GoalSchedule, PlanGoal } from './goalPlan';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export function defaultSchedule(): GoalSchedule {
  return { front_load: 0, weekdays: null, month_amounts: null, days_off: [], phases: [] };
}

/** The schedule as it is stored: null when it changes nothing, and all seven weekdays as every day. */
export function tidySchedule(schedule: GoalSchedule | null): GoalSchedule | null {
  if (!schedule) return null;
  const { front_load, month_amounts, days_off, phases } = schedule;
  const weekdays =
    schedule.weekdays && schedule.weekdays.length < 7 ? [...schedule.weekdays].sort((a, b) => a - b) : null;
  const plain = !front_load && !weekdays && !month_amounts && days_off.length === 0 && phases.length === 0;
  return plain ? null : { front_load, weekdays, month_amounts, days_off, phases };
}

type Kind = 'total' | 'repeating' | 'reading';

function kindOf(goal: PlanGoal): Kind {
  if (goal.goal_type === 'measurement') return 'reading';
  return goal.frequency_type === 'total' ? 'total' : 'repeating';
}

/** The months ('YYYY-MM') the goal runs in. */
export function scheduleMonths(goal: Pick<PlanGoal, 'start_date' | 'end_date'>): string[] {
  const months: string[] = [];
  let [year, month] = goal.start_date.split('-').map(Number);
  for (let key = goal.start_date.slice(0, 7); key <= goal.end_date.slice(0, 7); ) {
    months.push(key);
    month = (month % 12) + 1;
    if (month === 1) year++;
    key = `${year}-${String(month).padStart(2, '0')}`;
  }
  return months;
}

const nextDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** Whether any day from `from` to `to` is neither a date off nor outside the schedule's weekdays. */
function hasWorkDay(schedule: GoalSchedule, from: string, to: string): boolean {
  for (let day = from; day <= to; day = nextDay(day)) {
    const off = schedule.days_off.some((o) => day >= o.from && day <= o.to);
    const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
    if (!off && (!schedule.weekdays || schedule.weekdays.includes(weekday))) return true;
  }
  return false;
}

/** The first and last day of each part a reading goal is split into by its turning points. */
function parts(goal: PlanGoal, phases: GoalPhase[]): { from: string; to: string }[] {
  const froms = [goal.start_date, ...phases.map((p) => nextDay(p.until))];
  return froms.map((from, i) => ({ from, to: phases[i]?.until ?? goal.end_date }));
}

/** Whether something is left to work on: a day in the goal, or in every part of a reading goal. */
function workLeft(goal: PlanGoal, schedule: GoalSchedule): boolean {
  if (kindOf(goal) !== 'reading') return hasWorkDay(schedule, goal.start_date, goal.end_date);
  return parts(goal, schedule.phases).every((p) => hasWorkDay(schedule, p.from, p.to));
}

function kindProblem(kind: Kind, schedule: GoalSchedule): string | null {
  if (kind !== 'total' && schedule.month_amounts) return 'Only a total goal can set an amount for each month';
  if (kind !== 'reading' && schedule.phases.length > 0) return 'Only a latest reading goal can change direction';
  if (kind === 'reading' && schedule.weekdays) return 'A latest reading goal has no days of the week';
  if (kind === 'repeating' && schedule.front_load) return 'A daily or weekly goal has no slider';
  return null;
}

function daysOffProblem(goal: PlanGoal, schedule: GoalSchedule): string | null {
  let previous = '';
  for (const { from, to } of schedule.days_off) {
    if (to < from) return 'Dates off cannot end before they start';
    if (from < goal.start_date || to > goal.end_date) return "Dates off must be inside the goal's dates";
    if (previous && from <= previous) return 'Dates off must be in order and must not overlap';
    previous = to;
  }
  return null;
}

function monthsProblem(goal: PlanGoal, schedule: GoalSchedule): string | null {
  if (!schedule.month_amounts) return null;
  const months = scheduleMonths(goal);
  let total = 0;
  for (const [month, amount] of Object.entries(schedule.month_amounts)) {
    if (!months.includes(month)) return `${month} is outside the goal's dates`;
    if (amount < 0) return 'A month cannot have an amount below zero';
    total += amount;
    const first = `${month}-01` > goal.start_date ? `${month}-01` : goal.start_date;
    const [year, m] = month.split('-').map(Number);
    const monthEnd = new Date(Date.UTC(year, m, 0)).toISOString().slice(0, 10);
    const last = monthEnd < goal.end_date ? monthEnd : goal.end_date;
    if (amount > 0 && !hasWorkDay(schedule, first, last)) {
      return `${MONTHS[m - 1]} has no day left to work on, so its amount must be 0`;
    }
  }
  if (Math.abs(total - goal.target_value) > 0.01) {
    return `The months add up to ${Math.round(total * 100) / 100}, not ${goal.target_value}`;
  }
  return null;
}

function phasesProblem(goal: PlanGoal, schedule: GoalSchedule): string | null {
  let date = goal.start_date;
  let reading = goal.start_value;
  for (const phase of schedule.phases) {
    if (phase.until <= goal.start_date || phase.until >= goal.end_date) {
      return 'A turning point must be after the start date and before the end date';
    }
    if (phase.until <= date) return 'Turning points must be in date order';
    if (!(phase.reading > 0)) return 'A turning point needs a reading above zero';
    if (phase.reading === reading) return 'Each turning point must differ from the reading before it';
    date = phase.until;
    reading = phase.reading;
  }
  if (schedule.phases.length > 0 && reading === goal.target_value) {
    return 'The last turning point must differ from your target';
  }
  return null;
}

/** Why `goal.schedule` cannot be saved with this goal, or null when it can. */
export function scheduleProblem(goal: PlanGoal): string | null {
  const schedule = goal.schedule;
  if (!schedule) return null;
  return (
    kindProblem(kindOf(goal), schedule) ??
    daysOffProblem(goal, schedule) ??
    monthsProblem(goal, schedule) ??
    phasesProblem(goal, schedule) ??
    (workLeft(goal, schedule) ? null : 'Leave at least one day to work on')
  );
}

/**
 * `goal.schedule` without the parts that no longer fit the goal, for a goal whose dates, target or
 * kind changed. Amounts per month that no longer add up are the caller's to drop.
 */
export function fitSchedule(goal: PlanGoal): GoalSchedule | null {
  const old = goal.schedule;
  if (!old) return null;
  const kind = kindOf(goal);

  const days_off: GoalSchedule['days_off'] = [];
  for (const o of old.days_off) {
    const from = o.from > goal.start_date ? o.from : goal.start_date;
    const to = o.to < goal.end_date ? o.to : goal.end_date;
    if (from <= to) days_off.push({ from, to });
  }

  const phases: GoalPhase[] = [];
  if (kind === 'reading') {
    let date = goal.start_date;
    let reading = goal.start_value;
    for (const p of old.phases) {
      if (p.until <= date || p.until >= goal.end_date || p.reading === reading) continue;
      phases.push(p);
      date = p.until;
      reading = p.reading;
    }
    while (phases.length > 0 && phases[phases.length - 1].reading === goal.target_value) phases.pop();
  }

  const months = scheduleMonths(goal);
  const amountsFit = !!old.month_amounts && Object.keys(old.month_amounts).every((m) => months.includes(m));

  const schedule: GoalSchedule = {
    front_load: kind === 'repeating' ? 0 : old.front_load,
    weekdays: kind === 'reading' ? null : old.weekdays,
    month_amounts: kind === 'total' && amountsFit ? old.month_amounts : null,
    days_off,
    phases,
  };
  if (!workLeft(goal, schedule)) schedule.days_off = [];
  if (!workLeft(goal, schedule)) schedule.weekdays = null;
  return tidySchedule(schedule);
}

/** What a goal carried into a new month keeps: the slider and the days of the week. */
export function carriedSchedule(schedule: GoalSchedule | null): GoalSchedule | null {
  if (!schedule) return null;
  return tidySchedule({ ...defaultSchedule(), front_load: schedule.front_load, weekdays: schedule.weekdays });
}
