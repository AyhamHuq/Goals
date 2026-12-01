import apiClient from './client';
import { User } from '../types';

export interface GroupMember {
  id: string;
  display_name: string;
  avatar_color: string;
  role: 'admin' | 'member';
  /** Has a login attached; false for profiles nobody signed in to yet. */
  claimed: boolean;
}

export interface GroupDetail {
  id: string;
  name: string;
  members: GroupMember[];
  /** Whether the 9 PM "day is about to close" reminder is on for the group. */
  closeout_reminder_enabled: boolean;
  /** Only sent to group admins. */
  invite_code?: string;
}

export interface GroupPreview {
  name: string;
  member_count: number;
}

/** A join request this login is waiting on (from /api/me). */
export interface PendingRequest {
  id: string;
  group_name: string;
  created_at: string;
}

export interface JoinRequestRow {
  id: string;
  display_name: string;
  email: string;
  created_at: string;
}

export interface UnclaimedProfile {
  id: string;
  display_name: string;
  avatar_color: string;
}

export interface JoinRequests {
  requests: JoinRequestRow[];
  unclaimed_profiles: UnclaimedProfile[];
}

export async function createGroup(name: string, displayName: string): Promise<User> {
  const res = await apiClient.post<{ member: User }>('/groups', { name, display_name: displayName });
  return res.data.member;
}

export async function lookupGroup(code: string): Promise<GroupPreview> {
  const res = await apiClient.get<GroupPreview>(`/groups/lookup/${encodeURIComponent(code.trim())}`);
  return res.data;
}

export async function requestToJoin(code: string, displayName: string): Promise<void> {
  await apiClient.post('/groups/join', { code: code.trim(), display_name: displayName });
}

export async function cancelJoinRequest(): Promise<void> {
  await apiClient.delete('/groups/join');
}

export async function getCurrentGroup(): Promise<GroupDetail> {
  const res = await apiClient.get<GroupDetail>('/groups/current');
  return res.data;
}

export async function getJoinRequests(): Promise<JoinRequests> {
  const res = await apiClient.get<JoinRequests>('/groups/requests');
  return res.data;
}

/** With linkUserId the requester takes over that unclaimed profile (and its history). */
export async function approveJoinRequest(requestId: string, linkUserId?: string): Promise<void> {
  await apiClient.post(`/groups/requests/${requestId}/approve`, linkUserId ? { link_user_id: linkUserId } : {});
}

export async function rejectJoinRequest(requestId: string): Promise<void> {
  await apiClient.post(`/groups/requests/${requestId}/reject`);
}

export async function regenerateInviteCode(): Promise<string> {
  const res = await apiClient.post<{ invite_code: string }>('/groups/invite-code/regenerate');
  return res.data.invite_code;
}

export async function setMemberRole(memberId: string, role: 'admin' | 'member'): Promise<void> {
  await apiClient.patch(`/groups/members/${memberId}/role`, { role });
}
