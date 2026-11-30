import { QueryClient, useQuery } from '@tanstack/react-query';
import { getMe, MeResponse } from '../api/auth';

export const ME_QUERY_KEY = ['me'] as const;

export const SIGNED_OUT: MeResponse = { authUser: null, member: null };

/** Who is signed in: the login (authUser) and its profile in a group (member), either may be null. */
export function useMe() {
  return useQuery({
    queryKey: ME_QUERY_KEY,
    queryFn: getMe,
    staleTime: 60_000,
  });
}

/**
 * Forgets everything cached for the previous user and marks the session as signed out, so the
 * app falls back to the sign-in screen. ['me'] is updated in place (not removed) so the
 * components watching it re-render.
 */
export function resetToSignedOut(queryClient: QueryClient): void {
  queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== ME_QUERY_KEY[0] });
  queryClient.setQueryData(ME_QUERY_KEY, SIGNED_OUT);
}
