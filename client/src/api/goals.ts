import apiClient from './client';
import { Goal, FrequencyType, GoalType } from '../types';
import type { GoalSchedule } from '../utils/goalPlan';

export interface CreateGoalInput {
  user_id: string;
  category_id?: string | null;
  /** The goal's month; leave out when sending dates */
  period_key?: string;
  /** YYYY-MM-DD, both inclusive */
  start_date?: string;
  end_date?: string;
  /** A season sets the dates; leave out period_key and dates. Null takes a goal off its season */
  season_id?: string | null;
  title: string;
  target_value: number;
  unit: string;
  frequency_type: FrequencyType;
  goal_type?: GoalType;
  /** Measurement goals: where the reading starts */
  start_value?: number | null;
  /** How the work is spread over the dates; null = steady */
  schedule?: GoalSchedule | null;
  /** The big goal it is a smaller goal of; only my own */
  big_goal_id?: string | null;
}

export async function getGoals(userId: string, periodKey: string): Promise<Goal[]> {
  const res = await apiClient.get<Goal[]>('/goals', { params: { user_id: userId, period_key: periodKey } });
  return res.data;
}

/** My daily average in a goal type over the last `days` days, in the type's main unit. */
export interface RecentPace {
  days: number;
  per_day: number | null;
  unit: string;
}

export async function getRecentPace(categoryId: string): Promise<RecentPace> {
  const res = await apiClient.get<RecentPace>('/goals/recent-pace', { params: { category_id: categoryId } });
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
