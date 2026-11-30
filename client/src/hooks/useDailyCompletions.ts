import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { markDayComplete, unmarkDayComplete, getDayCompletions } from '../api/dailyCompletions';

/** Closed-out days (YYYY-MM-DD) for a user between from and to, inclusive. */
export function useDayCompletions(userId: string | undefined, from: string, to: string) {
  return useQuery({
    queryKey: ['day-completions', userId, from, to],
    queryFn: () => getDayCompletions(userId!, from, to),
    enabled: !!userId,
  });
}

export function useMarkDayComplete() {
  const queryClient = useQueryClient();
  return useMutation({
    // userId is accepted for existing callers; the server acts on the signed-in member
    mutationFn: ({ completedDate }: { userId?: string; completedDate: string }) =>
      markDayComplete(completedDate),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['day-completions'] });
    },
  });
}

export function useUnmarkDayComplete() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ completedDate }: { userId?: string; completedDate: string }) =>
      unmarkDayComplete(completedDate),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['day-completions'] });
    },
  });
}
