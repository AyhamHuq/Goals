import React, { createContext, useCallback, useContext, useEffect, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { User } from '../types';
import { getUsers, touchUser } from '../api/users';
import { AuthUser } from '../api/auth';
import type { PendingRequest } from '../api/groups';
import { setAuthLostHandler } from '../api/client';
import { ME_QUERY_KEY, resetToSignedOut, useMe } from '../hooks/useMe';

interface UserContextValue {
  /** The signed-in member's profile (from /api/me); null when signed out or without a profile. */
  selectedUser: User | null;
  /** The members of the signed-in user's group. */
  users: User[];
  /** True while /api/me or the group's member list is still loading. */
  usersLoading: boolean;
  /** The login behind the session; null when signed out. */
  authUser: AuthUser | null;
  /** The join request this login is waiting on (signed in, no profile yet); null otherwise. */
  pendingRequest: PendingRequest | null;
  /** True until /api/me has answered for the first time. */
  authLoading: boolean;
  /** Re-reads /api/me, e.g. after signing in or claiming a profile. */
  refreshMe: () => Promise<void>;
}

const UserContext = createContext<UserContextValue | undefined>(undefined);

export function UserProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const me = useMe();
  const member = me.data?.member ?? null;
  const authUser = me.data?.authUser ?? null;
  const pendingRequest = me.data?.pendingRequest ?? null;

  // Same key as useUsers(), so the member list is fetched once and shared.
  const usersQuery = useQuery({
    queryKey: ['users'],
    queryFn: getUsers,
    enabled: Boolean(member),
  });

  // Record activity once per page load for the signed-in member (admin engagement stats).
  const memberId = member?.id;
  useEffect(() => {
    if (!memberId) return;
    // The browser's zone lets notifications run on the member's own clock
    let timezone: string | undefined;
    try {
      timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch { /* leave it to the server's default */ }
    touchUser(memberId, timezone).catch(() => { /* non-critical */ });
  }, [memberId]);

  // A 401 from any call means the session ended: fall back to the sign-in screen without a reload.
  useEffect(() => {
    setAuthLostHandler((reason) => {
      if (reason === 'unauthorized') {
        resetToSignedOut(queryClient);
      } else {
        void queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
      }
    });
    return () => setAuthLostHandler(null);
  }, [queryClient]);

  const refreshMe = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
    await queryClient.invalidateQueries({ queryKey: ['users'] });
  }, [queryClient]);

  const value = useMemo<UserContextValue>(
    () => ({
      selectedUser: member,
      users: usersQuery.data ?? [],
      usersLoading: me.isLoading || (Boolean(member) && usersQuery.isLoading),
      authUser,
      pendingRequest,
      authLoading: me.isLoading,
      refreshMe,
    }),
    [member, usersQuery.data, usersQuery.isLoading, me.isLoading, authUser, pendingRequest, refreshMe],
  );

  return <UserContext.Provider value={value}>{children}</UserContext.Provider>;
}

export function useUserContext(): UserContextValue {
  const ctx = useContext(UserContext);
  if (!ctx) throw new Error('useUserContext must be used within UserProvider');
  return ctx;
}
