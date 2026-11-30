import apiClient from './client';
import type {
  OverviewStats,
  TrendPoint,
  HeatmapDay,
  AdminUser,
  AdminUserDetail,
  GoalDetail,
  EngagementStats,
  NotificationStats,
  Challenge,
  ChallengeActivityFeed,
} from '../types/admin';

export async function adminAuth(pin: string): Promise<void> {
  await apiClient.post('/admin/auth', { pin }, { withCredentials: true });
}

export async function adminLogout(): Promise<void> {
  await apiClient.post('/admin/logout', {}, { withCredentials: true });
}

export async function checkAdminAuth(): Promise<boolean> {
  try {
    await apiClient.get('/admin/check', { withCredentials: true });
    return true;
  } catch {
    return false;
  }
}

export interface AdminGroup {
  id: string;
  name: string;
  member_count: number;
  /** Members who have attached a login to their profile. */
  claimed_count: number;
  /** Join requests still waiting for a group admin's decision. */
  pending_requests: number;
  created_at: string;
  last_active_at: string | null;
}

/** Every group; the admin host has no member session, so /api/users cannot supply group ids. */
export async function getAdminGroups(): Promise<AdminGroup[]> {
  const res = await apiClient.get<AdminGroup[]>('/admin/groups', { withCredentials: true });
  return res.data;
}

// Every analytics call takes an optional groupId; undefined means "all groups" (axios drops
// undefined params, so no group_id is sent).

export async function getAdminOverview(from: string, to: string, groupId?: string): Promise<OverviewStats> {
  const res = await apiClient.get('/admin/overview', { params: { from, to, group_id: groupId }, withCredentials: true });
  return res.data;
}

export async function getAdminTrends(
  from: string,
  to: string,
  granularity: 'day' | 'week' | 'month',
  groupId?: string,
): Promise<TrendPoint[]> {
  const res = await apiClient.get('/admin/trends', {
    params: { from, to, granularity, group_id: groupId },
    withCredentials: true,
  });
  return res.data;
}

export async function getAdminHeatmap(year: number, userId?: string, groupId?: string): Promise<HeatmapDay[]> {
  const params: Record<string, unknown> = { year };
  if (userId) params.user_id = userId;
  if (groupId) params.group_id = groupId;
  const res = await apiClient.get('/admin/heatmap', { params, withCredentials: true });
  return res.data;
}

export async function getAdminUsers(from: string, to: string, groupId?: string): Promise<AdminUser[]> {
  const res = await apiClient.get('/admin/users', { params: { from, to, group_id: groupId }, withCredentials: true });
  return res.data;
}

export async function getAdminUserDetail(
  userId: string,
  from: string,
  to: string,
  groupId?: string,
): Promise<AdminUserDetail> {
  const res = await apiClient.get(`/admin/users/${userId}/detail`, {
    params: { from, to, group_id: groupId },
    withCredentials: true,
  });
  return res.data;
}

export async function getAdminGoalDetail(goalId: string, groupId?: string): Promise<GoalDetail> {
  const res = await apiClient.get(`/admin/goals/${goalId}/detail`, {
    params: { group_id: groupId },
    withCredentials: true,
  });
  return res.data;
}

export async function getAdminEngagement(from: string, to: string, groupId?: string): Promise<EngagementStats> {
  const res = await apiClient.get('/admin/engagement', { params: { from, to, group_id: groupId }, withCredentials: true });
  return res.data;
}

export async function getAdminNotifications(groupId?: string): Promise<NotificationStats> {
  const res = await apiClient.get('/admin/notifications', { params: { group_id: groupId }, withCredentials: true });
  return res.data;
}

// Challenge endpoints
export async function createAdminChallenge(
  groupId: string,
  durationDays: number,
  giftCardName?: string,
  giftCardAmount?: string,
): Promise<Challenge> {
  const res = await apiClient.post('/admin/challenges', {
    group_id: groupId,
    duration_days: durationDays,
    gift_card_name: giftCardName || undefined,
    gift_card_amount: giftCardAmount || undefined,
  }, { withCredentials: true });
  return res.data;
}

export async function setChallengeLeader(challengeId: string, userId: string): Promise<void> {
  await apiClient.post(`/admin/challenges/${challengeId}/leader`, { user_id: userId }, { withCredentials: true });
}

export async function getCurrentChallenge(groupId: string): Promise<Challenge | null> {
  const res = await apiClient.get('/admin/challenges/current', { params: { group_id: groupId }, withCredentials: true });
  return res.data.challenge;
}

export async function getChallengeActivity(challengeId: string): Promise<ChallengeActivityFeed> {
  const res = await apiClient.get(`/admin/challenges/${challengeId}/activity`, { withCredentials: true });
  return res.data;
}

export async function pickChallengeWinner(challengeId: string, userId: string): Promise<void> {
  await apiClient.post(`/admin/challenges/${challengeId}/winner`, { user_id: userId }, { withCredentials: true });
}

export async function cancelAdminChallenge(challengeId: string): Promise<void> {
  await apiClient.post(`/admin/challenges/${challengeId}/cancel`, {}, { withCredentials: true });
}

export async function getChallengeHistory(groupId: string): Promise<Challenge[]> {
  const res = await apiClient.get('/admin/challenges/history', { params: { group_id: groupId }, withCredentials: true });
  return res.data;
}

/** Issues a one-time link that attaches a login to an existing profile. */
export async function createClaimLink(userId: string): Promise<string> {
  const res = await apiClient.post<{ url: string }>('/admin/claims', { user_id: userId }, { withCredentials: true });
  return res.data.url;
}
