import { useQuery } from '@tanstack/react-query';
import { getPersonalDashboard, getGroupDashboard } from '../api/dashboard';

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
    refetchInterval: (query) =>
      query.state.data?.goals.some((g) => g.status === 'pending') ? PENDING_POLL_MS : false,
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
