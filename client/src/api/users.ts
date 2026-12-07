import apiClient from './client';
import { User } from '../types';

export interface UserPreferences {
  push_reminders_enabled?: boolean;
  /** Hour of the day (0-23) for the daily reminder */
  reminder_hour?: number;
}

export async function getUsers(): Promise<User[]> {
  const res = await apiClient.get<User[]>('/users');
  return res.data;
}

/** Records activity; `timezone` (the browser's IANA zone) is how the server knows the member's clock. */
export async function touchUser(id: string, timezone?: string): Promise<void> {
  await apiClient.patch(`/users/${id}/touch`, timezone ? { timezone } : {});
}

export async function updatePreferences(id: string, prefs: UserPreferences): Promise<User> {
  const res = await apiClient.patch<User>(`/users/${id}/preferences`, prefs);
  return res.data;
}
