import { useQuery, useQueries, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  getGoals,
  createGoal,
  updateGoal,
  deleteGoal,
  copyFromPrevious,
  carryOverGoals,
  getRecentPace,
  CreateGoalInput,
} from '../api/goals';

export function useGoals(userId: string | undefined, periodKey: string) {
  return useQuery({
    queryKey: ['goals', userId, periodKey],
    queryFn: () => getGoals(userId!, periodKey),
    enabled: !!userId,
  });
}

/** A member's goals running in any of `periodKeys`, each goal once. */
export function useGoalsInMonths(userId: string, periodKeys: string[]) {
  return useQueries({
    queries: periodKeys.map((periodKey) => ({
      queryKey: ['goals', userId, periodKey],
      queryFn: () => getGoals(userId, periodKey),
    })),
    combine: (results) => [...new Map(results.flatMap((r) => r.data ?? []).map((g) => [g.id, g])).values()],
  });
}

export function useRecentPace(categoryId: string | undefined) {
  return useQuery({
    queryKey: ['recent-pace', categoryId],
    queryFn: () => getRecentPace(categoryId!),
    enabled: !!categoryId,
  });
}

export function useCreateGoal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: CreateGoalInput) => createGoal(data),
    onSuccess: () => {
      // A goal with its own dates shows in every month it runs in
      qc.invalidateQueries({ queryKey: ['goals'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export function useUpdateGoal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<CreateGoalInput> }) =>
      updateGoal(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['goals'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export function useDeleteGoal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteGoal(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['goals'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export function useCarryOver() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: carryOverGoals,
    // Also on a 409 (the goals are already there): look again either way
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['goals'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export function useCopyFromPrevious() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: copyFromPrevious,
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: ['goals', variables.user_id, variables.to_period_key] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}
