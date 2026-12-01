import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  approveJoinRequest,
  cancelJoinRequest,
  createGroup,
  getCurrentGroup,
  getJoinRequests,
  regenerateInviteCode,
  rejectJoinRequest,
  requestToJoin,
  setMemberRole,
} from '../api/groups';
import { ME_QUERY_KEY } from './useMe';

export const GROUP_QUERY_KEY = ['group'] as const;
export const JOIN_REQUESTS_QUERY_KEY = ['group-requests'] as const;

/** My group with its members (and, for admins, the invite code). */
export function useCurrentGroup() {
  return useQuery({ queryKey: GROUP_QUERY_KEY, queryFn: getCurrentGroup });
}

/** Pending join requests and unclaimed profiles; the server only answers group admins. */
export function useJoinRequests(enabled: boolean) {
  return useQuery({ queryKey: JOIN_REQUESTS_QUERY_KEY, queryFn: getJoinRequests, enabled });
}

/** Group, member list and requests all change when people join or roles move. */
function useInvalidateGroup() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: GROUP_QUERY_KEY }),
      queryClient.invalidateQueries({ queryKey: JOIN_REQUESTS_QUERY_KEY }),
      queryClient.invalidateQueries({ queryKey: ['users'] }),
      queryClient.invalidateQueries({ queryKey: ['manage'] }), // the admin panel's member list and counts
    ]);
}

/** Onboarding calls: they change what /api/me answers (a profile, or a pending request). */
function useInvalidateMe() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
}

export function useCreateGroup() {
  const invalidateMe = useInvalidateMe();
  return useMutation({
    mutationFn: ({ name, displayName }: { name: string; displayName: string }) =>
      createGroup(name, displayName),
    onSuccess: invalidateMe,
  });
}

export function useRequestToJoin() {
  const invalidateMe = useInvalidateMe();
  return useMutation({
    mutationFn: ({ code, displayName }: { code: string; displayName: string }) =>
      requestToJoin(code, displayName),
    onSuccess: invalidateMe,
  });
}

export function useCancelJoinRequest() {
  const invalidateMe = useInvalidateMe();
  return useMutation({ mutationFn: () => cancelJoinRequest(), onSuccess: invalidateMe });
}

export function useApproveJoinRequest() {
  const invalidate = useInvalidateGroup();
  return useMutation({
    mutationFn: ({ requestId, linkUserId }: { requestId: string; linkUserId?: string }) =>
      approveJoinRequest(requestId, linkUserId),
    onSuccess: invalidate,
  });
}

export function useRejectJoinRequest() {
  const invalidate = useInvalidateGroup();
  return useMutation({ mutationFn: (requestId: string) => rejectJoinRequest(requestId), onSuccess: invalidate });
}

export function useRegenerateInviteCode() {
  const invalidate = useInvalidateGroup();
  return useMutation({ mutationFn: () => regenerateInviteCode(), onSuccess: invalidate });
}

export function useSetMemberRole() {
  const invalidate = useInvalidateGroup();
  const invalidateMe = useInvalidateMe(); // my own role may have changed
  return useMutation({
    mutationFn: ({ memberId, role }: { memberId: string; role: 'admin' | 'member' }) =>
      setMemberRole(memberId, role),
    onSuccess: () => Promise.all([invalidate(), invalidateMe()]),
  });
}
