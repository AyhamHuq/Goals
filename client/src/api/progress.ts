import apiClient from './client';
import { ProgressEntry } from '../types';

export interface CreateProgressInput {
  goal_id: string;
  /** An amount, or a reading. Give this or `change`. */
  value?: number;
  /** Latest-reading goals: a move from the reading before, up or (negative) down, in logged_unit */
  change?: number;
  logged_for: string;
  note?: string;
  logged_unit?: string;
  logged_value?: number;
}

/** An edit: the logged unit and amount are cleared with null (back to the goal's own unit) */
export type UpdateProgressInput = Partial<Omit<CreateProgressInput, 'goal_id' | 'logged_unit' | 'logged_value'>> & {
  logged_unit?: string | null;
  logged_value?: number | null;
};

export async function getProgress(goalId: string): Promise<ProgressEntry[]> {
  const res = await apiClient.get<ProgressEntry[]>('/progress', { params: { goal_id: goalId } });
  return res.data;
}

export async function createProgress(data: CreateProgressInput): Promise<ProgressEntry> {
  const res = await apiClient.post<ProgressEntry>('/progress', data);
  return res.data;
}

export async function updateProgress(
  id: string,
  data: UpdateProgressInput
): Promise<ProgressEntry> {
  const res = await apiClient.put<ProgressEntry>(`/progress/${id}`, data);
  return res.data;
}

export async function deleteProgress(id: string): Promise<void> {
  await apiClient.delete(`/progress/${id}`);
}
