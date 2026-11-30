import { useMutation, useQueryClient } from '@tanstack/react-query';
import { markDayComplete, unmarkDayComplete } from '../api/dailyCompletions';

export function useMarkDayComplete() {
  const queryClient = useQueryClient();
  return useMutation({
    // userId is accepted for existing callers; the server acts on the signed-in member
    mutationFn: ({ completedDate }: { userId?: string; completedDate: string }) =>
      markDayComplete(completedDate),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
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
    },
  });
}
