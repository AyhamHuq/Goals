import { useQuery } from '@tanstack/react-query';
import { getPersonalDashboard, getGroupDashboard, getGroupCompare, type CompareOver } from '../api/dashboard';

/**
 * How often a dashboard with a goal waiting for an admin looks again. The decision is made on
 * someone else's phone and nothing pushes it here, so without this the card says "Waiting for
 * approval" until the app is reopened. Same idea as the join-request waiting screen.
 */
export const PENDING_POLL_MS = 10_000;

export function usePersonalDashboard(
  userId: string | undefined,
  periodKey: string,
  selectedDay?: string,
) {
  return useQuery({
    queryKey: ['dashboard', 'personal', userId, periodKey, selectedDay],
    queryFn: () => getPersonalDashboard(userId!, periodKey, selectedDay),
    enabled: !!userId,
    // A goal that starts later can be the one waiting
    refetchInterval: (query) =>
      [...(query.state.data?.goals ?? []), ...(query.state.data?.upcoming ?? [])].some((g) => g.status === 'pending')
        ? PENDING_POLL_MS
        : false,
  });
}

export function useGroupDashboard(
  groupId: string | undefined,
  periodKey: string,
  selectedDay?: string,
) {
  return useQuery({
    queryKey: ['dashboard', 'group', groupId, periodKey, selectedDay],
    queryFn: () => getGroupDashboard(groupId!, periodKey, selectedDay),
    enabled: !!groupId,
  });
}

/** Everyone's amounts in one goal type (the Family race view). The group comes from the session. */
export function useGroupCompare(
  groupId: string | undefined,
  categoryId: string | undefined,
  over: CompareOver | undefined,
  selectedDay?: string,
) {
  return useQuery({
    queryKey: ['dashboard', 'compare', groupId, categoryId, over, selectedDay],
    queryFn: () => getGroupCompare(categoryId!, over!, selectedDay),
    enabled: !!groupId && !!categoryId && !!over,
  });
}
