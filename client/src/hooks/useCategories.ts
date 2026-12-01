import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  approveGoalType,
  approveUnit,
  getCategories,
  getGoalTypeRequests,
  proposeGoalType,
  proposeUnit,
  rejectGoalType,
  rejectUnit,
  updateGoalType,
  GoalTypeEdits,
  ProposeGoalTypeInput,
} from '../api/categories';

export const GOAL_TYPE_REQUESTS_QUERY_KEY = ['goal-type-requests'] as const;

/** The group's approved goal types with their units. */
export function useCategories(groupId: string | undefined) {
  return useQuery({
    queryKey: ['categories', groupId],
    queryFn: () => getCategories(groupId!),
    enabled: !!groupId,
  });
}

/** Type and unit proposals waiting for review; the server only answers group admins. */
export function useGoalTypeRequests(enabled: boolean) {
  return useQuery({ queryKey: GOAL_TYPE_REQUESTS_QUERY_KEY, queryFn: getGoalTypeRequests, enabled });
}

/** Types, requests and every goal list change when a type or unit is proposed, edited or decided. */
function useInvalidateGoalTypes() {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['categories'] }),
      qc.invalidateQueries({ queryKey: GOAL_TYPE_REQUESTS_QUERY_KEY }),
      qc.invalidateQueries({ queryKey: ['dashboard'] }),
      qc.invalidateQueries({ queryKey: ['goals'] }),
    ]);
}

export function useProposeGoalType() {
  const invalidate = useInvalidateGoalTypes();
  return useMutation({ mutationFn: (input: ProposeGoalTypeInput) => proposeGoalType(input), onSuccess: invalidate });
}

export function useProposeUnit() {
  const invalidate = useInvalidateGoalTypes();
  return useMutation({
    mutationFn: ({ categoryId, name, to_base }: { categoryId: string; name: string; to_base: number }) =>
      proposeUnit(categoryId, { name, to_base }),
    onSuccess: invalidate,
  });
}

export function useUpdateGoalType() {
  const invalidate = useInvalidateGoalTypes();
  return useMutation({
    mutationFn: ({ id, edits }: { id: string; edits: Omit<GoalTypeEdits, 'goal_type'> }) => updateGoalType(id, edits),
    onSuccess: invalidate,
  });
}

export function useApproveGoalType() {
  const invalidate = useInvalidateGoalTypes();
  return useMutation({
    mutationFn: ({ id, edits }: { id: string; edits?: GoalTypeEdits }) => approveGoalType(id, edits),
    onSuccess: invalidate,
  });
}

export function useRejectGoalType() {
  const invalidate = useInvalidateGoalTypes();
  return useMutation({
    mutationFn: ({ id, note }: { id: string; note?: string }) => rejectGoalType(id, note),
    onSuccess: invalidate,
  });
}

export function useApproveUnit() {
  const invalidate = useInvalidateGoalTypes();
  return useMutation({
    mutationFn: ({ unitId, to_base }: { unitId: string; to_base?: number }) => approveUnit(unitId, to_base),
    onSuccess: invalidate,
  });
}

export function useRejectUnit() {
  const invalidate = useInvalidateGoalTypes();
  return useMutation({
    mutationFn: ({ unitId, note }: { unitId: string; note?: string }) => rejectUnit(unitId, note),
    onSuccess: invalidate,
  });
}
