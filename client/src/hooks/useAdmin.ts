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

export function useAdminOverview(from: string, to: string) {
  return useQuery({
    queryKey: ['admin', 'overview', from, to],
    queryFn: () => getAdminOverview(from, to),
    staleTime: 60_000,
  });
}

export function useAdminTrends(from: string, to: string, granularity: 'day' | 'week' | 'month') {
  return useQuery({
    queryKey: ['admin', 'trends', from, to, granularity],
    queryFn: () => getAdminTrends(from, to, granularity),
    staleTime: 60_000,
  });
}

export function useAdminHeatmap(year: number, userId?: string) {
  return useQuery({
    queryKey: ['admin', 'heatmap', year, userId],
    queryFn: () => getAdminHeatmap(year, userId),
    staleTime: 60_000,
  });
}

export function useAdminUsers(from: string, to: string) {
  return useQuery({
    queryKey: ['admin', 'users', from, to],
    queryFn: () => getAdminUsers(from, to),
    staleTime: 60_000,
  });
}

export function useAdminUserDetail(userId: string, from: string, to: string) {
  return useQuery({
    queryKey: ['admin', 'user-detail', userId, from, to],
    queryFn: () => getAdminUserDetail(userId, from, to),
    staleTime: 60_000,
  });
}

export function useAdminGoalDetail(goalId: string) {
  return useQuery({
    queryKey: ['admin', 'goal-detail', goalId],
    queryFn: () => getAdminGoalDetail(goalId),
    staleTime: 60_000,
  });
}

export function useAdminEngagement(from: string, to: string) {
  return useQuery({
    queryKey: ['admin', 'engagement', from, to],
    queryFn: () => getAdminEngagement(from, to),
    staleTime: 60_000,
  });
}

export function useAdminNotifications() {
  return useQuery({
    queryKey: ['admin', 'notifications'],
    queryFn: getAdminNotifications,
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
