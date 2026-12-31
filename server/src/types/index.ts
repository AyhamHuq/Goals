import type { GoalSchedule } from '../services/goalPlan';

export type FrequencyType = 'total' | 'daily' | 'weekly';
export type GoalType = 'accumulation' | 'measurement';
/** Approval state of a goal type or unit (`category_units`, `categories`) */
export type ApprovalStatus = 'pending' | 'approved' | 'rejected';
/** A goal waits for (pending) or was refused (rejected) its type or unit's approval */
export type GoalStatus = 'active' | 'pending' | 'rejected';

export interface Group {
  id: string;
  name: string;
  invite_code: string;
  created_by: string | null;
  created_at: Date;
}

export interface User {
  id: string;
  group_id: string;
  display_name: string;
  avatar_color: string;
  sort_order: number;
  last_active_at: Date | null;
  created_at: Date;
  push_reminders_enabled: boolean;
  reminder_hour: number;
  auth_user_id: string | null;
  role: 'admin' | 'member';
}

export interface Category {
  id: string;
  group_id: string;
  name: string;
  /** Icon key (scale, pulse, speech, book, case, bookmark, cap, heart, leaf, star ...) */
  icon: string | null;
  sort_order: number;
  goal_type: GoalType;
  status: ApprovalStatus;
  created_at: Date;
}

/** One unit a category can be tracked in. `to_base` is how many main units one of this unit is. */
export interface CategoryUnit {
  id: string;
  name: string;
  /** null = no rate yet (legacy unit); the main unit is always 1 */
  to_base: number | null;
  is_main: boolean;
  sort_order: number;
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
  /** The big goal this is a smaller goal of; always the same owner's */
  big_goal_id: string | null;
  title: string;
  target_value: number;
  unit: string;
  frequency_type: FrequencyType;
  goal_type: GoalType;
  start_value: number | null;
  status: GoalStatus;
  is_archived: boolean;
  created_at: Date;
  updated_at: Date;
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
  goals_end_on: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface ProgressEntry {
  id: string;
  goal_id: string;
  value: number;
  logged_for: Date;
  note: string | null;
  logged_unit: string | null;
  logged_value: number | null;
  is_change: boolean;
  created_at: Date;
  updated_at: Date;
}

/** The signed-in member that `requireMember` attaches to `req.member`. */
export interface MemberContext {
  id: string;
  group_id: string;
  role: 'admin' | 'member';
}
