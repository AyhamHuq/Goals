import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  cancelChallenge,
  confirmChallengeWinner,
  createClaimLink,
  createExport,
  getChallengeHistory,
  getCurrentChallenge,
  getExports,
  getInsights,
  getManageMembers,
  getManageSettings,
  getManageSummary,
  getNotificationStats,
  nudgeMember,
  setChallengeLeader,
  startChallenge,
  updateManageSettings,
  type InsightsRange,
  type StartChallengeInput,
} from '../api/manage';
import { useGoalTypeRequests } from './useCategories';
import { useJoinRequests } from './useGroups';
import { ME_QUERY_KEY } from './useMe';

// Everything the admin panel caches lives under ['manage', ...], so one call refreshes it all.
const ROOT = ['manage'] as const;

export const useManageSummary = (enabled: boolean) =>
  useQuery({ queryKey: [...ROOT, 'summary'], queryFn: getManageSummary, enabled });

export const useManageMembers = (enabled = true) =>
  useQuery({ queryKey: [...ROOT, 'members'], queryFn: getManageMembers, enabled });

export const useInsights = (range: InsightsRange) =>
  useQuery({ queryKey: [...ROOT, 'insights', range], queryFn: () => getInsights(range) });

export const useCurrentChallenge = () =>
  useQuery({ queryKey: [...ROOT, 'challenge'], queryFn: getCurrentChallenge });

export const useChallengeHistory = () =>
  useQuery({ queryKey: [...ROOT, 'challenge-history'], queryFn: getChallengeHistory });

export const useManageSettings = () =>
  useQuery({ queryKey: [...ROOT, 'settings'], queryFn: getManageSettings });

export const useNotificationStats = () =>
  useQuery({ queryKey: [...ROOT, 'notification-stats'], queryFn: getNotificationStats });

export const useExports = () => useQuery({ queryKey: [...ROOT, 'exports'], queryFn: getExports });

/** What is waiting on the admin: join requests, goal types, and a challenge needing a leader or winner. */
export function useManageCounts(enabled: boolean) {
  const requests = useJoinRequests(enabled);
  const types = useGoalTypeRequests(enabled);
  const summary = useManageSummary(enabled);
  const members = requests.data?.requests.length ?? 0;
  const goalTypes = (types.data?.types.length ?? 0) + (types.data?.units.length ?? 0);
  const challenge = summary.data?.challenge?.needs_you ? 1 : 0;
  return { members, goalTypes, challenge, total: members + goalTypes + challenge };
}

function useRefreshManage() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ROOT });
}

export function useCreateClaimLink() {
  return useMutation({ mutationFn: (memberId: string) => createClaimLink(memberId) });
}

export function useNudgeMember() {
  const refresh = useRefreshManage();
  return useMutation({ mutationFn: (memberId: string) => nudgeMember(memberId), onSuccess: refresh });
}

/** A challenge change also changes the banner every member sees on Today and Family. */
function useRefreshChallenge() {
  const qc = useQueryClient();
  const refresh = useRefreshManage();
  return () => Promise.all([refresh(), qc.invalidateQueries({ queryKey: ['dashboard'] })]);
}

export function useStartChallenge() {
  const refresh = useRefreshChallenge();
  return useMutation({ mutationFn: (input: StartChallengeInput) => startChallenge(input), onSuccess: refresh });
}

export function useSetLeader() {
  const refresh = useRefreshChallenge();
  return useMutation({
    mutationFn: ({ challengeId, userId }: { challengeId: string; userId: string }) => setChallengeLeader(challengeId, userId),
    onSuccess: refresh,
  });
}

export function useConfirmWinner() {
  const refresh = useRefreshChallenge();
  return useMutation({
    mutationFn: ({ challengeId, userId }: { challengeId: string; userId: string }) => confirmChallengeWinner(challengeId, userId),
    onSuccess: refresh,
  });
}

export function useCancelChallenge() {
  const refresh = useRefreshChallenge();
  return useMutation({ mutationFn: (challengeId: string) => cancelChallenge(challengeId), onSuccess: refresh });
}

export function useUpdateManageSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (settings: Parameters<typeof updateManageSettings>[0]) => updateManageSettings(settings),
    onSuccess: (settings) => {
      qc.setQueryData([...ROOT, 'settings'], settings);
      // Members see the close-out switch in "My notifications"
      return Promise.all([qc.invalidateQueries({ queryKey: ['group'] }), qc.invalidateQueries({ queryKey: ME_QUERY_KEY })]);
    },
  });
}

export function useCreateExport() {
  const refresh = useRefreshManage();
  return useMutation({ mutationFn: (input: Parameters<typeof createExport>[0]) => createExport(input), onSuccess: refresh });
}
