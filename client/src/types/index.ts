import type { GoalSchedule, MonthProgress } from '../utils/goalPlan';

export type FrequencyType = 'total' | 'daily' | 'weekly';
export type GoalType = 'accumulation' | 'measurement';
/** Whether a goal can be logged: waiting on, or refused by, a group admin's review of its type or unit. */
export type GoalStatus = 'active' | 'pending' | 'rejected';

export interface User {
  id: string;
  group_id: string;
  display_name: string;
  avatar_color: string;
  phone: string | null;
  sort_order: number;
  last_active_at: string | null;
  created_at: string;
  push_reminders_enabled: boolean;
  /** Hour of the day (0-23) the daily reminder goes out */
  reminder_hour: number;
  role?: 'admin' | 'member';
}

/** One unit a goal type can be tracked in. `to_base` is how many main units one of it is. */
export interface CategoryUnit {
  id: string;
  name: string;
  /** null = no rate yet (legacy unit); the main unit is always 1 */
  to_base: number | null;
  is_main: boolean;
  sort_order: number;
}

/** A goal type, as returned by GET /api/categories (main unit first in `units`). */
export interface Category {
  id: string;
  name: string;
  /** Icon key (scale, pulse, speech, book, case, bookmark, cap, heart, leaf, star, ...) */
  icon: string | null;
  sort_order: number;
  goal_type: GoalType;
  units: CategoryUnit[];
  /** Non-archived active goals the group has in this type for the current month */
  goals_this_month: number;
}

export interface PersonRef {
  id: string;
  display_name: string;
}

/** A goal waiting on an admin's decision about its type or unit. */
export interface WaitingGoal {
  id: string;
  title: string;
  unit: string;
  target_value: number;
  owner: PersonRef;
}

/** A member's proposed new goal type, as listed for admins. */
export interface TypeRequest {
  id: string;
  name: string;
  icon: string | null;
  goal_type: GoalType;
  /** The proposed units, main first */
  units: CategoryUnit[];
  proposed_by: PersonRef | null;
  created_at: string;
  waiting_goals: WaitingGoal[];
  /** Approved types sharing a unit name or a name word with the proposal */
  similar: { id: string; name: string; units: string[] }[];
}

/** A member's proposed new unit on an approved type, as listed for admins. */
export interface UnitRequest {
  id: string;
  name: string;
  to_base: number | null;
  /** The approved type and its approved units */
  category: { id: string; name: string; icon: string | null; units: CategoryUnit[] };
  proposed_by: PersonRef | null;
  created_at: string;
  waiting_goals: WaitingGoal[];
}

export interface GoalTypeRequests {
  types: TypeRequest[];
  units: UnitRequest[];
}

/** A named stretch of days a group shares, like Ramadan. Goals on it move when an admin moves it. */
export interface Season {
  id: string;
  name: string;
  /** YYYY-MM-DD, both inclusive */
  start_date: string;
  end_date: string;
}

/** A season as the API lists it, with who uses it (active goals only). */
export interface SeasonSummary extends Season {
  goal_count: number;
  /** The first five people with a goal on it */
  people: { id: string; display_name: string; avatar_color: string }[];
}

export interface Goal {
  id: string;
  user_id: string;
  category_id: string | null;
  /** The month the goal starts in ('YYYY-MM'). Use the dates below for anything about time. */
  period_key: string;
  /** YYYY-MM-DD, both inclusive */
  start_date: string;
  end_date: string;
  /** null = steady */
  schedule: GoalSchedule | null;
  season_id: string | null;
  /** The big goal this is a smaller goal of */
  big_goal_id?: string | null;
  title: string;
  target_value: number;
  unit: string;
  frequency_type: FrequencyType;
  goal_type: GoalType;
  start_value: number | null;
  status: GoalStatus;
  is_archived: boolean;
  created_at: string;
  updated_at: string;
}

export interface ProgressEntry {
  id: string;
  goal_id: string;
  value: number;
  logged_for: string;
  note: string | null;
  logged_unit: string | null;
  logged_value: number | null;
  /** Logged as a change ("500 calories down"): logged_value, signed, in logged_unit. `value` is the reading it led to. */
  is_change: boolean;
  created_at: string;
  updated_at: string;
}

/** Something a member works toward that is not logged itself; its smaller goals are ordinary goals. */
export interface BigGoal {
  id: string;
  user_id: string;
  title: string;
  note: string | null;
  /** "By when", YYYY-MM-DD */
  target_date: string | null;
  /** YYYY-MM-DD; null while it is not achieved */
  achieved_on: string | null;
  /** How many smaller goals it has (for someone else's: the active ones) */
  goal_count: number;
  /** The last day any of them runs; null without any */
  goals_end_on?: string | null;
}

/** GET /api/big-goals/:id: with its smaller goals as they stand on the day asked for. */
export interface BigGoalDetail extends BigGoal {
  goals: GoalWithProgress[];
}

export interface GoalWithProgress {
  id: string;
  user_id: string;
  category_id: string | null;
  /** The month the goal starts in ('YYYY-MM'). Use the dates below for anything about time. */
  period_key: string;
  /** YYYY-MM-DD, both inclusive */
  start_date: string;
  end_date: string;
  /** null = steady */
  schedule: GoalSchedule | null;
  /** The season the goal runs over, if any */
  season: Pick<Season, 'id' | 'name'> | null;
  /** The big goal this is a smaller goal of */
  big_goal: { id: string; title: string } | null;
  /**
   * The goal's share of the month being viewed; null for a goal that is exactly one calendar month
   * (its own figures are the month's). Anything about a month (Month so far, History, averages)
   * uses `month.percentage` when there is one. See monthProgress in utils/goalPlan.ts.
   */
  month: MonthProgress | null;
  /** When the goal was made: a month's goals can be set ahead of it */
  created_at?: string | null;
  title: string;
  category: { id: string; name: string; units: CategoryUnit[] } | null;
  target_value: number;
  unit: string;
  frequency_type: FrequencyType;
  goal_type: GoalType;
  start_value: number | null;
  status: GoalStatus;
  /** What is waiting or refused: the type itself, or only this goal's unit */
  status_reason: 'new_type' | 'new_unit' | null;
  /** The admin's note when the goal was not approved */
  status_note: string | null;
  /** The deciding admin's display name */
  status_decided_by: string | null;
  status_decided_at: string | null;
  current_value: number;
  expected_value: number | null;
  percentage: number;
  on_track: boolean | null;
  recent_entries: Pick<ProgressEntry, 'id' | 'value' | 'logged_for' | 'note' | 'logged_unit' | 'logged_value' | 'is_change'>[];
  day_entries: Pick<ProgressEntry, 'id' | 'value' | 'logged_for' | 'note' | 'logged_unit' | 'logged_value' | 'is_change'>[];
  day_entry_count: number;
  like_count: number;
  liked_by: string[];
}

export interface ActiveChallengeInfo {
  id: string;
  end_date: string;
  days_remaining: number;
  total_days: number;
  status: 'active' | 'judging';
  gift_card_name: string | null;
  gift_card_amount: string | null;
  leader_id: string | null;
  leader_name: string | null;
  /** Who picked the leader and when; null until an admin has picked one */
  leader_set_by_name: string | null;
  leader_set_at: string | null;
}

export interface PersonalDashboardResponse {
  period_key: string;
  days_in_month: number;
  days_elapsed: number;
  weeks_elapsed: number;
  streak: number;
  day_completed: boolean;
  selected_day: string;
  /** YYYY-MM-DD: the last day the member logged or closed out, in any month; null if never */
  last_logged_on: string | null;
  /** Goals running on the viewed day (in History: every goal that ran in the month) */
  goals: GoalWithProgress[];
  /** Goals that start after the viewed day, soonest first; empty in History */
  upcoming: GoalWithProgress[];
  /** Goals that ended earlier in the viewed month, latest first; empty in History */
  ended: GoalWithProgress[];
  /** Longer goals that ended last month, in the week up to the viewed day; no part of this month */
  just_ended?: GoalWithProgress[];
  active_challenge: ActiveChallengeInfo | null;
}

export interface UserGoalSummary {
  user: Pick<User, 'id' | 'display_name' | 'avatar_color'>;
  goals: GoalWithProgress[];
  /** Goals that ended earlier in the viewed month: they still count in its average */
  ended: GoalWithProgress[];
}

export interface GroupDashboardResponse {
  users: UserGoalSummary[];
}

/** One person's progress in a goal type, in the type's main unit. */
export interface GroupCompareMember {
  user: UserGoalSummary['user'];
  /** Goals of this type whose unit converts, added up */
  goal_count: number;
  /** Main-unit logged amount or signed measurement change per day, starting on day 1 */
  daily: number[];
  total: number;
}

/** GET /api/dashboard/group/compare: everyone's amounts in one goal type, for the race view. */
export interface GroupCompareResponse {
  /** Approved units, main first; to_base null = no rate yet */
  category: { id: string; name: string; units: CategoryUnit[] };
  /** The month compared; null over a season */
  period_key: string | null;
  season: Pick<Season, 'id' | 'name'> | null;
  /** The first day of the month or season */
  start_date: string;
  /** Inclusive: the viewed day clamped to the month or season */
  end_date: string;
  days: number;
  /** People with at least one convertible goal; total desc, then sort_order */
  members: GroupCompareMember[];
  /** Goals left out because their unit has no rate to the main unit */
  unconverted: { user: UserGoalSummary['user']; unit: string }[];
}
