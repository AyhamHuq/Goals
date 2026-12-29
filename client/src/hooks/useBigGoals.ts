import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createBigGoal, deleteBigGoal, getBigGoal, getBigGoals, updateBigGoal, UpdateBigGoalInput } from '../api/bigGoals';
import { PENDING_POLL_MS } from './useDashboard';

/*
 * The queries live under 'dashboard', so whatever refreshes the dashboards (a log, a goal, a type
 * decision) refreshes big goals too.
 */

export function useBigGoals(userId: string | undefined) {
  return useQuery({
    queryKey: ['dashboard', 'big-goals', userId],
    queryFn: () => getBigGoals(userId!),
    enabled: !!userId,
  });
}

export function useBigGoal(id: string, day: string) {
  return useQuery({
    queryKey: ['dashboard', 'big-goal', id, day],
    queryFn: () => getBigGoal(id, day),
    refetchInterval: (query) =>
      query.state.data?.goals.some((g) => g.status === 'pending') ? PENDING_POLL_MS : false,
  });
}

/** A change to big goals shows in lists, on pages and on the goal cards that name one. */
function useRefresh() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ['dashboard'] });
    qc.invalidateQueries({ queryKey: ['goals'] });
  };
}

export function useCreateBigGoal() {
  const refresh = useRefresh();
  return useMutation({ mutationFn: createBigGoal, onSuccess: refresh });
}

export function useUpdateBigGoal() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: UpdateBigGoalInput }) => updateBigGoal(id, data),
    onSuccess: refresh,
  });
}

export function useDeleteBigGoal() {
  const refresh = useRefresh();
  return useMutation({ mutationFn: deleteBigGoal, onSuccess: refresh });
}
