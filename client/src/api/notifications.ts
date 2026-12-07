import apiClient from './client';

// My notifications (/api/notifications/*). Shapes are in ARCHITECTURE.md, "Personalized notifications".

export type NotificationCategory =
  | 'pace'
  | 'streak'
  | 'milestone'
  | 'family'
  | 'planning'
  | 'recap'
  | 'welcome_back'
  | 'group';

/** The categories a member can switch: group events (join requests, challenges) are always on. */
export type UserCategory = Exclude<NotificationCategory, 'group'>;

export interface ChannelSwitch {
  push: boolean;
  email: boolean;
}

export interface NotificationPreferences {
  push_reminders_enabled: boolean;
  /** Hour (0-23) of the check-in when smart timing is off, and until the usual hour is learned */
  reminder_hour: number;
  smart_timing: boolean;
  /** The hour (0-23) this member usually logs, once learned */
  usual_log_hour: number | null;
  /** IANA zone the member's notifications run on */
  timezone: string | null;
  quiet_start: number;
  quiet_end: number;
  /** Most pushes per day: 1, 2 or 3 */
  daily_cap: number;
  channels: Record<NotificationCategory, ChannelSwitch>;
}

export interface NotificationPreferencesPatch {
  push_reminders_enabled?: boolean;
  reminder_hour?: number;
  smart_timing?: boolean;
  timezone?: string;
  quiet_start?: number;
  quiet_end?: number;
  daily_cap?: number;
  channels?: Partial<Record<UserCategory, Partial<ChannelSwitch>>>;
}

export type DeliveryOutcome = 'sent' | 'queued' | 'skipped_pref' | 'skipped_cap' | 'duplicate' | 'no_target' | 'failed';

export async function getNotificationPreferences(): Promise<NotificationPreferences> {
  const res = await apiClient.get<NotificationPreferences>('/notifications/preferences');
  return res.data;
}

export async function updateNotificationPreferences(patch: NotificationPreferencesPatch): Promise<NotificationPreferences> {
  const res = await apiClient.patch<NotificationPreferences>('/notifications/preferences', patch);
  return res.data;
}

/** Sends this member a test push right now. */
export async function sendTestNotification(): Promise<DeliveryOutcome> {
  const res = await apiClient.post<{ outcome: DeliveryOutcome }>('/notifications/test');
  return res.data.outcome;
}
