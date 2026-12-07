import apiClient from './client';
import { Goal, FrequencyType, GoalType } from '../types';

export interface CreateGoalInput {
  user_id: string;
  category_id?: string | null;
  period_key: string;
  title: string;
  target_value: number;
  unit: string;
  frequency_type: FrequencyType;
  goal_type?: GoalType;
  /** Measurement goals: where the reading starts */
  start_value?: number | null;
}

export async function getGoals(userId: string, periodKey: string): Promise<Goal[]> {
  const res = await apiClient.get<Goal[]>('/goals', { params: { user_id: userId, period_key: periodKey } });
  return res.data;
}

export async function createGoal(data: CreateGoalInput): Promise<Goal> {
  const res = await apiClient.post<Goal>('/goals', data);
  return res.data;
}

export async function updateGoal(id: string, data: Partial<CreateGoalInput>): Promise<Goal> {
  const res = await apiClient.put<Goal>(`/goals/${id}`, data);
  return res.data;
}

export async function deleteGoal(id: string): Promise<void> {
  await apiClient.delete(`/goals/${id}`);
}

export interface CarryOverPick {
  from_goal_id: string;
  target_value: number;
}

/** The New month screen: last month's goals become this month's, each with the chosen target. */
export async function carryOverGoals(goals: CarryOverPick[]): Promise<Goal[]> {
  const res = await apiClient.post<Goal[]>('/goals/carry-over', { goals });
  return res.data;
}

export async function copyFromPrevious(data: {
  user_id: string;
  from_period_key: string;
  to_period_key: string;
}): Promise<Goal[]> {
  const res = await apiClient.post<Goal[]>('/goals/copy-from-previous', data);
  return res.data;
}
