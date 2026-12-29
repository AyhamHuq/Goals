import { GoalSchedule, PlanGoal, monthShare } from '../../../../utils/goalPlan';
import { fitSchedule, scheduleMonths, scheduleProblem, tidySchedule } from '../../../../utils/goalSchedule';
import { parsePositive } from '../../../../utils/unitRates';

/* The schedule as it is being edited, and the GoalSchedule it stands for. */

export interface ScheduleDraft {
  frontLoad: number;
  /** null = every day */
  weekdays: number[] | null;
  /** 'YYYY-MM' -> what is typed; null while the slider decides */
  months: Record<string, string> | null;
  daysOff: DateRange[];
  /** Dates off being filled in, before "Add" */
  addingOff: DateRange | null;
  phases: { until: string; reading: string }[];
}

export interface DateRange {
  from: string;
  to: string;
}

export function newScheduleDraft(schedule: GoalSchedule | null | undefined): ScheduleDraft {
  const amounts = schedule?.month_amounts;
  return {
    frontLoad: schedule?.front_load ?? 0,
    weekdays: schedule?.weekdays ?? null,
    months: amounts ? Object.fromEntries(Object.entries(amounts).map(([m, v]) => [m, String(v)])) : null,
    daysOff: schedule?.days_off ?? [],
    addingOff: null,
    phases: schedule?.phases.map((p) => ({ until: p.until, reading: String(p.reading) })) ?? [],
  };
}

/** A goal without its schedule: what the draft's schedule is read against. */
export type BareGoal = Omit<PlanGoal, 'schedule'>;

/**
 * The draft as a schedule for `goal`, holding only what its kind of goal has. Dates off and turning
 * points that the goal's dates no longer reach are left behind.
 */
function written(draft: ScheduleDraft, goal: BareGoal): GoalSchedule {
  const reading = goal.goal_type === 'measurement';
  const total = !reading && goal.frequency_type === 'total';
  return {
    front_load: reading || total ? draft.frontLoad : 0,
    weekdays: reading ? null : draft.weekdays,
    month_amounts:
      total && draft.months
        ? Object.fromEntries(scheduleMonths(goal).map((m) => [m, Number(draft.months![m]) || 0]))
        : null,
    days_off: draft.daysOff
      .map((o) => ({
        from: o.from > goal.start_date ? o.from : goal.start_date,
        to: o.to < goal.end_date ? o.to : goal.end_date,
      }))
      .filter((o) => o.from <= o.to),
    phases: reading
      ? draft.phases
          .filter((p) => p.until > goal.start_date && p.until < goal.end_date && parsePositive(p.reading) !== null)
          .map((p) => ({ until: p.until, reading: parsePositive(p.reading)! }))
          .sort((a, b) => a.until.localeCompare(b.until))
      : [],
  };
}

/** What would be saved: null for a plain steady goal. */
export function savedSchedule(draft: ScheduleDraft, goal: BareGoal): GoalSchedule | null {
  return tidySchedule(written(draft, goal));
}

/** The goal as the draft plans it, leaving out what is not right yet. For previews. */
export function plannedGoal(draft: ScheduleDraft, goal: BareGoal): PlanGoal {
  return { ...goal, schedule: fitSchedule({ ...goal, schedule: written(draft, goal) }) };
}

/** Why the draft cannot be saved, or null when it can. */
export function draftProblem(draft: ScheduleDraft, goal: BareGoal): string | null {
  if (draft.addingOff) {
    const added = addDaysOff(draft, goal);
    if ('problem' in added) return added.problem;
  }
  if (goal.goal_type === 'measurement' && draft.phases.some((p) => !p.until || parsePositive(p.reading) === null)) {
    return 'Give each turning point a reading and a date';
  }
  if (goal.goal_type === 'measurement' && draft.phases.some((p) => p.until <= goal.start_date || p.until >= goal.end_date)) {
    return 'A turning point must be after the start date and before the end date';
  }
  return scheduleProblem({ ...goal, schedule: savedSchedule(draft, goal) });
}

/** The dates off being filled in as part of the list, or what is wrong with them. */
export function addDaysOff(
  { daysOff, addingOff }: Pick<ScheduleDraft, 'daysOff' | 'addingOff'>,
  goal: Pick<BareGoal, 'start_date' | 'end_date'>,
): { daysOff: DateRange[] } | { problem: string } {
  const range = { from: addingOff?.from ?? '', to: addingOff?.to || addingOff?.from || '' };
  if (!range.from) return { problem: 'Choose the first day off.' };
  if (range.to < range.from) return { problem: 'The last day is before the first.' };
  if (range.from < goal.start_date || range.to > goal.end_date) return { problem: "Dates off must be inside the goal's dates." };
  if (daysOff.some((o) => range.from <= o.to && range.to >= o.from)) return { problem: 'Some of those days are already off.' };
  return { daysOff: [...daysOff, range].sort((a, b) => a.from.localeCompare(b.from)) };
}

/** The draft with the dates off being filled in added to it; unchanged while something is wrong with them. */
export function settleDaysOff(draft: ScheduleDraft, goal: BareGoal): ScheduleDraft {
  const { addingOff } = draft;
  if (!addingOff) return draft;
  if (!addingOff.from && !addingOff.to) return { ...draft, addingOff: null };
  const added = addDaysOff(draft, goal);
  return 'problem' in added ? draft : { ...draft, daysOff: added.daysOff, addingOff: null };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** The months filled in with what the plan has them at now, adding up to the target exactly. */
export function monthsFromPlan(goal: PlanGoal): Record<string, string> {
  const months = scheduleMonths(goal);
  let left = goal.target_value;
  return Object.fromEntries(
    months.map((m, i) => {
      const amount =
        i === months.length - 1
          ? Math.max(round2(left), 0)
          : Math.min(Math.round(monthShare(goal, m)?.planned ?? 0), left);
      left -= amount;
      return [m, String(amount)];
    }),
  );
}
