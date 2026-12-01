export type FrequencyType = 'total' | 'daily' | 'weekly';
export type GoalType = 'accumulation' | 'measurement';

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
  /** Non-archived goals the group has in this type for the current month */
  goals_this_month: number;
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
  created_at: string;
  updated_at: string;
}

export interface GoalWithProgress {
  id: string;
  user_id: string;
  category_id: string | null;
  period_key: string;
  title: string;
  category: { id: string; name: string; units: CategoryUnit[] } | null;
  target_value: number;
  unit: string;
  frequency_type: FrequencyType;
  goal_type: GoalType;
  start_value: number | null;
  current_value: number;
  expected_value: number | null;
  percentage: number;
  on_track: boolean | null;
  recent_entries: Pick<ProgressEntry, 'id' | 'value' | 'logged_for' | 'note' | 'logged_unit' | 'logged_value'>[];
  day_entries: Pick<ProgressEntry, 'id' | 'value' | 'logged_for' | 'note' | 'logged_unit' | 'logged_value'>[];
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
}

export interface PersonalDashboardResponse {
  period_key: string;
  days_in_month: number;
  days_elapsed: number;
  weeks_elapsed: number;
  streak: number;
  day_completed: boolean;
  selected_day: string;
  goals: GoalWithProgress[];
  active_challenge: ActiveChallengeInfo | null;
}

export interface UserGoalSummary {
  user: Pick<User, 'id' | 'display_name' | 'avatar_color'>;
  goals: GoalWithProgress[];
}

export interface GroupDashboardResponse {
  users: UserGoalSummary[];
}
