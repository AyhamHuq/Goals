import apiClient from './client';

// The admin panel's API (/api/manage/*): group admins only, always about their own group.

export interface ManageMember {
  id: string;
  display_name: string;
  avatar_color: string;
  role: 'admin' | 'member';
  claimed: boolean;
  /** 'email' and/or 'google'; empty while the profile is unclaimed */
  sign_in: string[];
  reminders_on: boolean;
  reminder_hour: number;
  devices: number;
  last_logged_on: string | null;
  days_since_log: number;
  inactive: boolean;
  nudged_today: boolean;
}

export async function getManageMembers(): Promise<{ members: ManageMember[]; inactive_after_days: number }> {
  const res = await apiClient.get('/manage/members');
  return res.data;
}

export async function createClaimLink(memberId: string): Promise<{ url: string; expires_at: string }> {
  const res = await apiClient.post(`/manage/members/${memberId}/claim-link`);
  return res.data;
}

export async function nudgeMember(memberId: string): Promise<void> {
  await apiClient.post(`/manage/members/${memberId}/nudge`);
}

// ── Summary (badge) ──────────────────────────────────────────────────────────

export interface ManageSummary {
  challenge: { id: string; status: 'active' | 'judging'; needs_you: boolean; reason: 'judging' | 'no_leader' | null } | null;
}

export async function getManageSummary(): Promise<ManageSummary> {
  const res = await apiClient.get('/manage/summary');
  return res.data;
}

// ── Insights ─────────────────────────────────────────────────────────────────

export type InsightsRange = 'week' | 'month' | 'quarter' | 'all';
export type Bucket = 'morning' | 'midday' | 'evening' | 'late';

export interface InsightsMember extends ManageMember {
  days_logged: number;
  days_possible: number;
  entries: number;
  avg_progress: number | null;
}

export interface Insights {
  today: string;
  range: { key: InsightsRange; label: string; from: string; to: string; prev: { from: string; to: string; label: string } | null };
  kpis: {
    active: { count: number; total: number; most_inactive: { user_id: string; display_name: string; days: number } | null };
    avg_progress: { pct: number; prev_pct: number | null; delta: number | null; compare_label: string | null };
    entries: { count: number; prev: number | null; change_pct: number | null };
    closed_out: { pct: number; days: number; possible: number; prev_pct: number | null };
    cheers: { count: number; prev: number | null; change_pct: number | null };
  };
  series: { granularity: 'day' | 'week'; points: Array<{ date: string; entries: number; closed_out: number }> };
  /** 4 time-of-day rows (morning, midday, evening, late) by 7 weekdays (Sunday first) */
  when: { cells: number[][]; busiest: Bucket[] };
  reminder_hour: number;
  members: InsightsMember[];
}

export async function getInsights(range: InsightsRange): Promise<Insights> {
  const res = await apiClient.get('/manage/insights', { params: { range } });
  return res.data;
}

// ── Challenges ───────────────────────────────────────────────────────────────

export interface ManageChallenge {
  id: string;
  group_id: string;
  start_date: string;
  end_date: string;
  status: 'active' | 'judging' | 'completed' | 'cancelled';
  gift_card_name: string | null;
  gift_card_amount: string | null;
  leader_id: string | null;
  leader_name: string | null;
  leader_set_by_name: string | null;
  leader_set_at: string | null;
  days_remaining: number;
  total_days: number;
}

export interface Standing {
  user_id: string;
  display_name: string;
  avatar_color: string;
  days_closed: number;
  days_so_far: number;
  goals: Array<{ id: string; title: string; target_value: number; unit: string; percentage: number }>;
  progress: number;
  is_leader: boolean;
}

export interface ChallengeHistoryItem {
  id: string;
  start_date: string;
  end_date: string;
  status: 'completed' | 'cancelled';
  gift_card_name: string | null;
  gift_card_amount: string | null;
  players: number;
  winner_id: string | null;
  winner_name: string | null;
}

export async function getCurrentChallenge(): Promise<{ challenge: ManageChallenge | null; standings: Standing[] }> {
  const res = await apiClient.get('/manage/challenges/current');
  return res.data;
}

export async function getChallengeHistory(): Promise<ChallengeHistoryItem[]> {
  const res = await apiClient.get('/manage/challenges/history');
  return res.data.challenges;
}

export interface StartChallengeInput {
  gift_card_name: string;
  gift_card_amount?: string;
  duration_days: number;
}

export async function startChallenge(input: StartChallengeInput): Promise<void> {
  await apiClient.post('/manage/challenges', input);
}

export async function setChallengeLeader(challengeId: string, userId: string): Promise<void> {
  await apiClient.post(`/manage/challenges/${challengeId}/leader`, { user_id: userId });
}

export async function confirmChallengeWinner(challengeId: string, userId: string): Promise<void> {
  await apiClient.post(`/manage/challenges/${challengeId}/winner`, { user_id: userId });
}

export async function cancelChallenge(challengeId: string): Promise<void> {
  await apiClient.post(`/manage/challenges/${challengeId}/cancel`);
}

// ── Reminder settings ────────────────────────────────────────────────────────

export interface ManageSettings {
  reminder_default_enabled: boolean;
  reminder_default_hour: number;
  closeout_reminder_enabled: boolean;
  /** Hour (0-23) of the "before a day closes" nudge; read-only here */
  closeout_hour: number;
  /** Defaults copied onto new members */
  default_smart_timing: boolean;
  default_quiet_start: number;
  default_quiet_end: number;
  /** "Share finishes with the group" and the Sunday recap email: they apply to everyone at once */
  share_finishes_enabled: boolean;
  weekly_recap_enabled: boolean;
}

export type ManageSettingsChange = Partial<Omit<ManageSettings, 'closeout_hour'>>;

export async function getManageSettings(): Promise<ManageSettings> {
  const res = await apiClient.get('/manage/settings');
  return res.data;
}

export async function updateManageSettings(settings: ManageSettingsChange): Promise<ManageSettings> {
  const res = await apiClient.patch('/manage/settings', settings);
  return res.data;
}

/** How the group's "on pace" check-ins did over the last 7 days. */
export interface NotificationStats {
  checkins_sent_7d: number;
  /** Share (0-100) that led to a log within 2 hours; null when none were sent */
  led_to_log_2h_pct: number | null;
}

export async function getNotificationStats(): Promise<NotificationStats> {
  const res = await apiClient.get('/manage/notifications/stats');
  return res.data;
}

// ── Export ───────────────────────────────────────────────────────────────────

export type ExportFile = 'activity' | 'goals' | 'weekly' | 'challenges';
export type ExportRange = 'month' | 'year' | 'all' | 'custom';

export interface ExportRecord {
  id: string;
  files: ExportFile[];
  range_label: string;
  from_date: string | null;
  to_date: string;
  created_at: string;
  created_by_name: string | null;
}

export async function getExports(): Promise<ExportRecord[]> {
  const res = await apiClient.get('/manage/exports');
  return res.data.exports;
}

export async function createExport(input: {
  files: ExportFile[];
  range: ExportRange;
  from?: string;
  to?: string;
}): Promise<ExportRecord> {
  const res = await apiClient.post('/manage/exports', input);
  return res.data.export;
}

/** Same-origin download link (the session cookie goes along with the navigation). */
export const exportDownloadUrl = (id: string): string => `/api/manage/exports/${id}/download`;
