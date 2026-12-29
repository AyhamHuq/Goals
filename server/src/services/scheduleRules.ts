/**
 * The `schedule` of a goal as the API takes it: its shape here, and what it may hold for the goal
 * it is on in goalSchedule.ts (scheduleProblem), which the workshop uses too.
 */
import { z } from 'zod';
import { isIsoDay } from './goalDates';
import type { GoalSchedule } from './goalPlan';
import { defaultSchedule, scheduleMonths, fitSchedule, scheduleProblem, tidySchedule } from './goalSchedule';
import type { PlanGoal } from './goalPlan';

const day = z.string().refine(isIsoDay, 'Must be a date written YYYY-MM-DD');
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Must be a month written YYYY-MM');

/** A schedule in a request body; what is left out is as in no schedule. */
export const scheduleSchema = z
  .strictObject({
    front_load: z.number().min(0).max(1).default(0),
    weekdays: z
      .array(z.number().int().min(0).max(6))
      .min(1)
      .max(7)
      .refine((days) => new Set(days).size === days.length, 'A day of the week is listed twice')
      .nullable()
      .default(null),
    month_amounts: z.record(month, z.number()).nullable().default(null),
    days_off: z.array(z.strictObject({ from: day, to: day })).max(20).default([]),
    phases: z.array(z.strictObject({ until: day, reading: z.number() })).max(3).default([]),
  })
  .nullable();

/** The schedule to store for `goal` as sent, or why it cannot be. */
export function acceptSchedule(goal: PlanGoal): { schedule: GoalSchedule | null } | { error: string } {
  const schedule = tidySchedule(goal.schedule ?? defaultSchedule());
  const error = scheduleProblem({ ...goal, schedule });
  return error ? { error } : { schedule };
}

/**
 * The stored schedule of a goal that changes from `before` to `after` without a new one: the parts
 * that no longer fit are dropped. Amounts per month go altogether when the months or the target
 * change, since they would no longer say what was meant.
 */
export function refitSchedule(before: PlanGoal, after: PlanGoal): GoalSchedule | null {
  if (!before.schedule) return null;
  const amountsStand =
    after.target_value === before.target_value &&
    scheduleMonths(after).join() === scheduleMonths(before).join();
  return fitSchedule({
    ...after,
    schedule: amountsStand ? before.schedule : { ...before.schedule, month_amounts: null },
  });
}
