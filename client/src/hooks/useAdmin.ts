import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  getAdminGroups,
  getAdminOverview,
  getAdminTrends,
  getAdminHeatmap,
  getAdminUsers,
  getAdminUserDetail,
  getAdminGoalDetail,
  getAdminEngagement,
  getAdminNotifications,
  getCurrentChallenge,
  getChallengeActivity,
  createAdminChallenge,
  pickChallengeWinner,
  setChallengeLeader,
  cancelAdminChallenge,
  getChallengeHistory,
} from '../api/admin';

export function useAdminGroups() {
  return useQuery({
    queryKey: ['admin', 'groups'],
    queryFn: getAdminGroups,
    staleTime: 60_000,
  });
}

// Analytics hooks take the selected group (undefined = all groups) as their last argument and
// put it in the query key, so switching groups refetches instead of showing the previous group.

export function useAdminOverview(from: string, to: string, groupId?: string) {
  return useQuery({
    queryKey: ['admin', 'overview', from, to, groupId],
    queryFn: () => getAdminOverview(from, to, groupId),
    staleTime: 60_000,
  });
}

export function useAdminTrends(from: string, to: string, granularity: 'day' | 'week' | 'month', groupId?: string) {
  return useQuery({
    queryKey: ['admin', 'trends', from, to, granularity, groupId],
    queryFn: () => getAdminTrends(from, to, granularity, groupId),
    staleTime: 60_000,
  });
}

export function useAdminHeatmap(year: number, userId?: string, groupId?: string) {
  return useQuery({
    queryKey: ['admin', 'heatmap', year, userId, groupId],
    queryFn: () => getAdminHeatmap(year, userId, groupId),
    staleTime: 60_000,
  });
}

export function useAdminUsers(from: string, to: string, groupId?: string) {
  return useQuery({
    queryKey: ['admin', 'users', from, to, groupId],
    queryFn: () => getAdminUsers(from, to, groupId),
    staleTime: 60_000,
  });
}

export function useAdminUserDetail(userId: string, from: string, to: string, groupId?: string) {
  return useQuery({
    queryKey: ['admin', 'user-detail', userId, from, to, groupId],
    queryFn: () => getAdminUserDetail(userId, from, to, groupId),
    staleTime: 60_000,
  });
}

export function useAdminGoalDetail(goalId: string, groupId?: string) {
  return useQuery({
    queryKey: ['admin', 'goal-detail', goalId, groupId],
    queryFn: () => getAdminGoalDetail(goalId, groupId),
    staleTime: 60_000,
  });
}

export function useAdminEngagement(from: string, to: string, groupId?: string) {
  return useQuery({
    queryKey: ['admin', 'engagement', from, to, groupId],
    queryFn: () => getAdminEngagement(from, to, groupId),
    staleTime: 60_000,
  });
}

export function useAdminNotifications(groupId?: string) {
  return useQuery({
    queryKey: ['admin', 'notifications', groupId],
    queryFn: () => getAdminNotifications(groupId),
    staleTime: 60_000,
  });
}

export function useCurrentChallenge(groupId: string | undefined) {
  return useQuery({
    queryKey: ['admin', 'challenge', 'current', groupId],
    queryFn: () => getCurrentChallenge(groupId!),
    enabled: !!groupId,
    staleTime: 30_000,
  });
}

export function useChallengeActivity(challengeId: string | undefined) {
  return useQuery({
    queryKey: ['admin', 'challenge', 'activity', challengeId],
    queryFn: () => getChallengeActivity(challengeId!),
    enabled: !!challengeId,
    staleTime: 30_000,
  });
}

export function useChallengeHistory(groupId: string | undefined) {
  return useQuery({
    queryKey: ['admin', 'challenge', 'history', groupId],
    queryFn: () => getChallengeHistory(groupId!),
    enabled: !!groupId,
    staleTime: 60_000,
  });
}

export function useCreateChallenge() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ groupId, durationDays, giftCardName, giftCardAmount }: {
      groupId: string; durationDays: number; giftCardName?: string; giftCardAmount?: string;
    }) => createAdminChallenge(groupId, durationDays, giftCardName, giftCardAmount),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'challenge'] });
    },
  });
}

export function usePickWinner() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ challengeId, userId }: { challengeId: string; userId: string }) =>
      pickChallengeWinner(challengeId, userId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'challenge'] });
    },
  });
}

export function useSetLeader() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ challengeId, userId }: { challengeId: string; userId: string }) =>
      setChallengeLeader(challengeId, userId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'challenge'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export function useCancelChallenge() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (challengeId: string) => cancelAdminChallenge(challengeId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'challenge'] });
    },
  });
}
