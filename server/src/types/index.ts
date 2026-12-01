export type FrequencyType = 'total' | 'daily' | 'weekly';
export type GoalType = 'accumulation' | 'measurement';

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

export interface Goal {
  id: string;
  user_id: string;
  category_id: string | null;
  period_key: string;
  title: string;
  target_value: number;
  unit: string;
  frequency_type: FrequencyType;
  goal_type: GoalType;
  start_value: number | null;
  is_archived: boolean;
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
  created_at: Date;
  updated_at: Date;
}

/** The signed-in member that `requireMember` attaches to `req.member`. */
export interface MemberContext {
  id: string;
  group_id: string;
  role: 'admin' | 'member';
}
