import { addDays, differenceInCalendarDays, format, parseISO } from 'date-fns';
import type { NotificationPreferences } from '../api/notifications';
import type { BigGoal, Category, CategoryUnit, Goal, ProgressEntry, Season, User } from '../types';

/* What the practice family is made of: plain rows, as the server's tables hold them. */

type Decision = {
  status: 'approved' | 'pending' | 'rejected';
  proposed_by: string;
  decided_by: string | null;
  decided_at: string | null;
  note: string | null;
};

export type UnitRow = CategoryUnit & Decision;
export type TypeRow = Omit<Category, 'units' | 'goals_this_month'> & Decision & { units: UnitRow[] };
export type BigGoalRow = Omit<BigGoal, 'goal_count' | 'goals_end_on'>;
export type GoalRow = Goal & { big_goal_id: string | null };

/** The gift card challenge that is running. */
export interface ChallengeRow {
  id: string;
  start_date: string;
  end_date: string;
  gift_card_name: string;
  gift_card_amount: string;
  leader_id: string | null;
  leader_set_by: string | null;
  leader_set_at: string | null;
}

export interface PracticeData {
  group: { id: string; name: string };
  /** In the order the family is listed */
  members: User[];
  types: TypeRow[];
  /** Goals and entries are in the order they were made, which is how ties are settled */
  goals: GoalRow[];
  entries: ProgressEntry[];
  closeOuts: { user_id: string; day: string }[];
  cheers: { goal_id: string; day: string; user_id: string }[];
  seasons: Season[];
  bigGoals: BigGoalRow[];
  challenge: ChallengeRow | null;
  /** The member's own */
  notifications: NotificationPreferences;
}

/** `day` (YYYY-MM-DD) moved by `n` days. */
export const shiftDay = (day: string, n: number): string => format(addDays(parseISO(day), n), 'yyyy-MM-dd');

/** Whole days from `a` to `b`. */
export const daysBetween = (a: string, b: string): number => differenceInCalendarDays(parseISO(b), parseISO(a));

/** The first and last day of a YYYY-MM month. */
export function monthDays(periodKey: string): { first: string; last: string } {
  const [y, m] = periodKey.split('-').map(Number);
  return { first: `${periodKey}-01`, last: format(new Date(y, m, 0), 'yyyy-MM-dd') };
}

export const round2 = (n: number): number => Math.round(n * 100) / 100;

/** A goal's entries, oldest first. */
export function entriesOf(data: PracticeData, goalId: string): ProgressEntry[] {
  // Sorting is stable, so entries of one day stay in the order they were made
  return data.entries.filter((e) => e.goal_id === goalId).sort((a, b) => a.logged_for.localeCompare(b.logged_for));
}

/** The type's units people can use, main first. */
export function approvedUnits(type: TypeRow): CategoryUnit[] {
  return type.units.filter((u) => u.status === 'approved').map(plainUnit);
}

export const plainUnit = ({ id, name, to_base, is_main, sort_order }: CategoryUnit): CategoryUnit => ({
  id,
  name,
  to_base,
  is_main,
  sort_order,
});

/** Something the server would refuse. Always a 4xx, never one that ends a session (401, 403). */
export class Refusal extends Error {
  constructor(
    readonly status: 400 | 404 | 409,
    message: string,
    readonly body: object = { error: message },
  ) {
    super(message);
  }
}
