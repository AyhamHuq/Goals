import type { CreateGoalInput } from '../api/goals';
import type { Goal } from '../types';
import type { GoalSchedule, PlanGoal } from '../utils/goalPlan';
import { defaultSchedule, fitSchedule, scheduleMonths, scheduleProblem, tidySchedule } from '../utils/goalSchedule';
import { Refusal, monthDays, round2 } from './data';
import type { GoalRow, PracticeData, TypeRow } from './data';
import { sameName } from './readingChain';

/*
 * What a goal may be, as routes/goals.ts, goalTypeService (resolveGoalType) and scheduleRules check
 * it on the server. Each refuses by throwing.
 */

const START_VALUE_REQUIRED = 'start_value is required for measurement goals';

/** The type and unit for a goal. `proposer` may also use a type or unit of their own that is waiting. */
export function resolveType(data: PracticeData, typeId: string | null | undefined, unitName: string, proposer: string | null) {
  const usable = (row: { status: string; proposed_by: string }) =>
    row.status === 'approved' || (row.status === 'pending' && row.proposed_by === proposer);
  const type = data.types.find((t) => t.id === typeId && usable(t));
  if (!type) throw new Refusal(400, 'Unknown category');
  const unit = type.units.find((u) => sameName(u.name, unitName) && usable(u));
  if (!unit) throw new Refusal(400, 'Unknown unit for this goal type');
  const waiting = type.status === 'pending' || unit.status === 'pending';
  return { type, unit: unit.name, status: waiting ? ('pending' as const) : ('active' as const) };
}

/** Can an entry of a goal in `goalUnit` be logged in `unit`? Another unit needs a rate on both sides. */
export function canLogInUnit(type: TypeRow | undefined, goalUnit: string, unit: string): boolean {
  if (sameName(goalUnit, unit)) return true;
  const rated = (name: string) =>
    !!type?.units.some((u) => u.status === 'approved' && sameName(u.name, name) && u.to_base !== null);
  return rated(goalUnit) && rated(unit);
}

function checkDates(start: string, end: string): void {
  if (end < start) throw new Refusal(400, 'The end date is before the start date');
  if (end >= `${Number(start.slice(0, 4)) + 5}${start.slice(4)}`) throw new Refusal(400, 'A goal can run for at most 5 years');
}

function seasonOf(data: PracticeData, id: string) {
  const season = data.seasons.find((s) => s.id === id);
  if (!season) throw new Refusal(400, 'Unknown season');
  return season;
}

function checkTarget(target: number | undefined): void {
  if (target !== undefined && !(target > 0)) throw new Refusal(400, 'The target must be more than 0');
}

export function checkBigGoal(data: PracticeData, userId: string, id: string | null | undefined): void {
  if (id && !data.bigGoals.some((b) => b.id === id && b.user_id === userId)) throw new Refusal(400, 'Unknown big goal');
}

function acceptSchedule(goal: PlanGoal): GoalSchedule | null {
  const schedule = tidySchedule(goal.schedule && { ...defaultSchedule(), ...goal.schedule });
  const problem = scheduleProblem({ ...goal, schedule });
  if (problem) throw new Refusal(400, problem);
  return schedule;
}

type NewGoal = Omit<GoalRow, 'id' | 'created_at' | 'updated_at'>;

/** A new goal of `userId`, from what POST /api/goals takes. */
export function newGoal(data: PracticeData, userId: string, input: Omit<CreateGoalInput, 'user_id'>): NewGoal {
  checkTarget(input.target_value);
  const { type, unit, status } = resolveType(data, input.category_id, input.unit, userId);
  const start_value = input.start_value ?? null;
  if (type.goal_type === 'measurement' && start_value === null) throw new Refusal(400, START_VALUE_REQUIRED);

  let start_date = input.start_date;
  let end_date = input.end_date;
  if (input.season_id) ({ start_date, end_date } = seasonOf(data, input.season_id));
  else if (input.period_key) ({ first: start_date, last: end_date } = monthDays(input.period_key));
  if (!start_date || !end_date) throw new Refusal(400, 'Give one of period_key, start_date and end_date, or season_id');
  checkDates(start_date, end_date);
  checkBigGoal(data, userId, input.big_goal_id);

  const goal: NewGoal = {
    user_id: userId,
    category_id: type.id,
    period_key: start_date.slice(0, 7),
    start_date,
    end_date,
    schedule: input.schedule ?? null,
    season_id: input.season_id ?? null,
    big_goal_id: input.big_goal_id ?? null,
    title: input.title,
    target_value: round2(input.target_value),
    unit,
    frequency_type: input.frequency_type,
    goal_type: type.goal_type,
    start_value: start_value === null ? null : round2(start_value),
    status,
    is_archived: false,
  };
  return { ...goal, schedule: acceptSchedule(goal) };
}

/** `goal` after what PUT /api/goals/:id takes. */
export function changedGoal(data: PracticeData, goal: GoalRow, fields: Partial<CreateGoalInput>): GoalRow {
  if (Object.values(fields).every((v) => v === undefined)) throw new Refusal(400, 'No fields to update');
  if (fields.season_id && (fields.start_date || fields.end_date)) throw new Refusal(400, 'Give a season or dates, not both');
  checkTarget(fields.target_value);
  checkBigGoal(data, goal.user_id, fields.big_goal_id);

  const next: GoalRow = {
    ...goal,
    title: fields.title ?? goal.title,
    target_value: round2(fields.target_value ?? goal.target_value),
    frequency_type: fields.frequency_type ?? goal.frequency_type,
    start_value: fields.start_value === undefined ? goal.start_value : fields.start_value && round2(fields.start_value),
    big_goal_id: fields.big_goal_id === undefined ? goal.big_goal_id : fields.big_goal_id,
  };

  // Another type or unit moves the goal: only onto approved ones, and it is active from then on
  const typeId = fields.category_id === undefined ? goal.category_id : fields.category_id;
  const unitName = fields.unit ?? goal.unit;
  if (typeId !== goal.category_id || !sameName(unitName, goal.unit)) {
    if (data.entries.some((e) => e.goal_id === goal.id && e.is_change)) {
      throw new Refusal(400, 'This goal has changes logged, so its type and unit stay');
    }
    const { type, unit } = resolveType(data, typeId, unitName, null);
    if (type.goal_type === 'measurement' && next.start_value === null) throw new Refusal(400, START_VALUE_REQUIRED);
    Object.assign(next, { category_id: type.id, unit, goal_type: type.goal_type, status: 'active' } satisfies Partial<Goal>);
  }

  if (fields.season_id) {
    const season = seasonOf(data, fields.season_id);
    Object.assign(next, { season_id: season.id, start_date: season.start_date, end_date: season.end_date });
  } else {
    next.start_date = fields.start_date ?? goal.start_date;
    next.end_date = fields.end_date ?? goal.end_date;
    const moved = next.start_date !== goal.start_date || next.end_date !== goal.end_date;
    if (moved) checkDates(next.start_date, next.end_date);
    // Dates set by hand take it off its season
    if (moved || fields.season_id === null) next.season_id = null;
  }

  if (fields.schedule !== undefined) {
    next.schedule = acceptSchedule({ ...next, schedule: fields.schedule });
  } else if (goal.schedule) {
    // Amounts per month go when the months or the target change; the rest is trimmed to fit
    const amountsStand =
      next.target_value === goal.target_value && scheduleMonths(next).join() === scheduleMonths(goal).join();
    next.schedule = fitSchedule({
      ...next,
      schedule: amountsStand ? goal.schedule : { ...goal.schedule, month_amounts: null },
    });
  }
  return next;
}
