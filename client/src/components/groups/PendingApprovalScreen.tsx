import React, { useEffect, useState } from 'react';
import { Alert, Box, Button, CircularProgress, Paper, Typography } from '@mui/material';
import AuthShell from '../auth/AuthShell';
import { authCardSx } from './authCard';
import { useUserContext } from '../../context/UserContext';
import { useSignOut } from '../../hooks/useSignOut';
import { useCancelJoinRequest } from '../../hooks/useGroups';

/** How often to check whether an admin has decided, on top of checking when the app regains focus. */
export const POLL_INTERVAL_MS = 20_000;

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
      <Paper elevation={0} sx={authCardSx}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          <CircularProgress size={28} aria-label="Waiting for approval" />
          <Typography variant="h6" component="p" sx={{ fontWeight: 700 }}>
            Waiting for {groupName} to approve you
          </Typography>
        </Box>
        <Typography variant="body2" color="text.secondary">
          A group admin has been notified. This page updates by itself once they decide, so you can
          leave it open or come back later.
        </Typography>
        {error && (
          <Alert severity="error" role="alert">
            {error}
          </Alert>
        )}
        <Button variant="outlined" onClick={() => void handleCancel()} disabled={cancel.isPending}>
          Cancel request
        </Button>
        {authUser && (
          <Typography variant="caption" color="text.secondary" align="center">
            Signed in as {authUser.email}
          </Typography>
        )}
        <Button size="small" onClick={() => void signOut()}>
          Sign out
        </Button>
      </Paper>
    </AuthShell>
  );
}
