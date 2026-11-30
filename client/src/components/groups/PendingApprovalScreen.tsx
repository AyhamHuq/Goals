import React, { useEffect, useState } from 'react';
import { Alert, Box, Button, Typography } from '@mui/material';
import AuthShell from '../auth/AuthShell';
import { useUserContext } from '../../context/UserContext';
import { useSignOut } from '../../hooks/useSignOut';
import { useCancelJoinRequest } from '../../hooks/useGroups';
import { COLORS } from '../../theme/tokens';

/** How often to check whether an admin has decided, on top of checking when the app regains focus. */
export const POLL_INTERVAL_MS = 20_000;

function ClockBadge() {
  return (
    <Box
      role="img"
      aria-label="Waiting for approval"
      sx={{
        width: 88,
        height: 88,
        borderRadius: '50%',
        bgcolor: COLORS.challenge.bg,
        border: `1px solid ${COLORS.challenge.border}`,
        color: COLORS.challenge.icon,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="8.5" />
        <path d="M12 7.5V12l3 2" />
      </svg>
    </Box>
  );
}

/** Signed in, join request sent: waits for a group admin to approve. */
export default function PendingApprovalScreen() {
  const { authUser, pendingRequest, refreshMe } = useUserContext();
  const signOut = useSignOut();
  const cancel = useCancelJoinRequest();
  const [error, setError] = useState<string | null>(null);

  // Approval happens on someone else's phone: look again on focus and every ~20s
  useEffect(() => {
    const check = () => {
      if (document.visibilityState !== 'hidden') void refreshMe();
    };
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    const timer = window.setInterval(check, POLL_INTERVAL_MS);
    return () => {
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
      window.clearInterval(timer);
    };
  }, [refreshMe]);

  const handleCancel = async () => {
    setError(null);
    try {
      await cancel.mutateAsync();
      await refreshMe();
    } catch {
      setError('Could not cancel your request. Please try again.');
    }
  };

  const groupName = pendingRequest?.group_name ?? 'the group';

  return (
    <AuthShell title="Request sent">
      <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 2.5 }}>
        <ClockBadge />
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
          <Typography component="p" sx={{ fontSize: 18, fontWeight: 600 }}>
            Waiting for {groupName} to approve you
          </Typography>
          <Typography sx={{ fontSize: 15, color: COLORS.muted, lineHeight: 1.5 }}>
            A group admin has been notified. This page updates by itself once they decide, so you can leave it open or come back later.
          </Typography>
        </Box>
        {error && (
          <Alert severity="error" role="alert" sx={{ alignSelf: 'stretch' }}>
            {error}
          </Alert>
        )}
        <Button variant="outlined" onClick={() => void handleCancel()} disabled={cancel.isPending}>
          Cancel request
        </Button>
        <Box sx={{ display: 'grid', gap: 0.5, justifyItems: 'center' }}>
          {authUser && (
            <Typography variant="caption" color="text.secondary">
              Signed in as {authUser.email}
            </Typography>
          )}
          <Button size="small" variant="text" onClick={() => void signOut()}>
            Sign out
          </Button>
        </Box>
      </Box>
    </AuthShell>
  );
}
