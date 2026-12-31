import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { authClient } from '../lib/authClient';
import { usePractice } from '../practice/PracticeContext';
import { resetToSignedOut } from './useMe';

/**
 * Ends the session, forgets everything cached for the previous user, and returns to sign-in. In the
 * practice family it only leaves practice: the real account stays signed in.
 */
export function useSignOut() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { on: practising, leave } = usePractice();

  return useCallback(async () => {
    if (practising) return leave('/tour');
    try {
      await authClient.signOut();
    } catch {
      /* the cookie may already be gone; either way this device is done */
    }
    resetToSignedOut(queryClient);
    navigate('/', { replace: true });
  }, [queryClient, navigate, practising, leave]);
}
