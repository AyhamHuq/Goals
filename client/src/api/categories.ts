import apiClient from './client';
import { Category, CategoryUnit, GoalType, GoalTypeRequests } from '../types';

/** Approved goal types (with approved units) for the caller's group. */
export async function getCategories(groupId: string): Promise<Category[]> {
  const res = await apiClient.get<Category[]>('/categories', { params: { group_id: groupId } });
  return res.data;
}

export type ApprovalState = 'approved' | 'pending';

export interface ProposedUnit {
  name: string;
  /** How many main units one of this is; ignored for the first (main) unit */
  to_base?: number;
}

export interface ProposeGoalTypeInput {
  name: string;
  icon: string;
  goal_type: GoalType;
  /** units[0] is the main unit */
  units: ProposedUnit[];
}

/** Propose a new goal type: approved at once for admins, pending for members. */
export async function proposeGoalType(
  data: ProposeGoalTypeInput,
): Promise<{ category: Category; status: ApprovalState }> {
  const res = await apiClient.post<{ category: Category; status: ApprovalState }>('/categories', data);
  return res.data;
}

/** Propose a new unit on an approved type. */
export async function proposeUnit(
  categoryId: string,
  data: { name: string; to_base: number },
): Promise<{ unit: CategoryUnit; status: ApprovalState }> {
  const res = await apiClient.post<{ unit: CategoryUnit; status: ApprovalState }>(`/categories/${categoryId}/units`, data);
  return res.data;
}

export interface GoalTypeEdits {
  name?: string;
  icon?: string;
  /** Review only (not allowed when editing an approved type) */
  goal_type?: GoalType;
  /** New rates for existing units. The main unit's rate and unit names cannot change. */
  units?: { id: string; to_base: number }[];
  add_units?: { name: string; to_base: number }[];
}

/** Admin: change an approved type's name, icon and rates, or add units. */
export async function updateGoalType(id: string, edits: Omit<GoalTypeEdits, 'goal_type'>): Promise<Category> {
  const res = await apiClient.patch<{ category: Category }>(`/categories/${id}`, edits);
  return res.data.category;
}

/** Admin: type and unit proposals waiting for a decision, oldest first. */
export async function getGoalTypeRequests(): Promise<GoalTypeRequests> {
  const res = await apiClient.get<GoalTypeRequests>('/categories/requests');
  return res.data;
}

/** Admin: approve a proposed type (optionally with fixes). Its waiting goals become active. */
export async function approveGoalType(id: string, edits: GoalTypeEdits = {}): Promise<Category> {
  const res = await apiClient.post<{ category: Category }>(`/categories/${id}/approve`, edits);
  return res.data.category;
}

export async function rejectGoalType(id: string, note?: string): Promise<void> {
  await apiClient.post(`/categories/${id}/reject`, note ? { note } : {});
}

/** Admin: approve a proposed unit, optionally with a corrected rate. */
export async function approveUnit(unitId: string, to_base?: number): Promise<CategoryUnit> {
  const res = await apiClient.post<{ unit: CategoryUnit }>(
    `/categories/units/${unitId}/approve`,
    to_base === undefined ? {} : { to_base },
  );
  return res.data.unit;
}

export async function rejectUnit(unitId: string, note?: string): Promise<void> {
  await apiClient.post(`/categories/units/${unitId}/reject`, note ? { note } : {});
}
