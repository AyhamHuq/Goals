import { format, isToday, isYesterday, parseISO } from 'date-fns';
import type { Goal, GoalWithProgress } from '../types';

/** The editable Goal behind a dashboard goal, for the edit form. */
export function toEditableGoal(goal: GoalWithProgress): Goal {
  return {
    id: goal.id,
    user_id: goal.user_id,
    category_id: goal.category_id,
    period_key: goal.period_key,
    start_date: goal.start_date,
    end_date: goal.end_date,
    schedule: goal.schedule,
    season_id: goal.season?.id ?? null,
    big_goal_id: goal.big_goal?.id ?? null,
    title: goal.title,
    target_value: goal.target_value,
    unit: goal.unit,
    frequency_type: goal.frequency_type,
    goal_type: goal.goal_type,
    start_value: goal.start_value,
    status: goal.status,
    is_archived: false,
    created_at: '',
    updated_at: '',
  };
}

/** Goals waiting on, or refused by, an admin cannot be logged. A missing status means active. */
export const isActive = (goal: Pick<GoalWithProgress, 'status'>): boolean =>
  !goal.status || goal.status === 'active';

/** What is waiting or refused, as the card's eyebrow: "Swimming · new type", "Reading · books (new unit)". */
export function statusEyebrow(goal: GoalWithProgress): string {
  const category = goal.category?.name;
  if (goal.status_reason === 'new_type') return category ? `${category} · new type` : 'New type';
  if (goal.status_reason === 'new_unit')
    return category ? `${category} · ${goal.unit} (new unit)` : `${goal.unit} (new unit)`;
  return category ?? '';
}

/** The thing an admin is reviewing, for "An admin is reviewing Swimming." */
export function reviewSubject(goal: GoalWithProgress): string {
  return goal.status_reason === 'new_unit' ? goal.unit : (goal.category?.name ?? goal.title);
}

/** "today", "yesterday" or "Nov 12". */
export function decidedWhen(iso: string | null): string | null {
  if (!iso) return null;
  const d = parseISO(iso);
  if (isNaN(d.getTime())) return null;
  if (isToday(d)) return 'today';
  if (isYesterday(d)) return 'yesterday';
  return format(d, 'MMM d');
}

/** "Omar, admin · today": who refused the goal, and when. */
export function decisionAttribution(
  goal: Pick<GoalWithProgress, 'status_decided_by' | 'status_decided_at'>,
): string {
  const who = goal.status_decided_by ? `${goal.status_decided_by}, admin` : 'An admin';
  const when = decidedWhen(goal.status_decided_at);
  return when ? `${who} · ${when}` : who;
}
