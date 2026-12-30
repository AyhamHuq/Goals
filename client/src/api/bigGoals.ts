import apiClient from './client';
import type { BigGoal, BigGoalDetail } from '../types';
import type { CreateGoalInput } from './goals';

export interface CreateBigGoalInput {
  title: string;
  note: string | null;
  /** YYYY-MM-DD */
  target_date: string | null;
  /** Smaller goals to create with it, all or none */
  goals?: CreateGoalInput[];
}

export interface UpdateBigGoalInput {
  title?: string;
  note?: string | null;
  target_date?: string | null;
  /** The day it was achieved; null undoes it */
  achieved_on?: string | null;
}

export async function getBigGoals(userId: string): Promise<BigGoal[]> {
  const res = await apiClient.get<BigGoal[]>('/big-goals', { params: { user_id: userId } });
  return res.data;
}

/** A big goal with its smaller goals as they stand on `day`. */
export async function getBigGoal(id: string, day: string): Promise<BigGoalDetail> {
  const res = await apiClient.get<BigGoalDetail>(`/big-goals/${id}`, { params: { day } });
  return res.data;
}

export async function createBigGoal(data: CreateBigGoalInput): Promise<BigGoal> {
  const res = await apiClient.post<BigGoal>('/big-goals', data);
  return res.data;
}

export async function updateBigGoal(id: string, data: UpdateBigGoalInput): Promise<BigGoal> {
  const res = await apiClient.put<BigGoal>(`/big-goals/${id}`, data);
  return res.data;
}

export async function deleteBigGoal(id: string): Promise<void> {
  await apiClient.delete(`/big-goals/${id}`);
}
