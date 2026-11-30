import React, { useEffect } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { Box, Button, CircularProgress, Paper, Typography } from '@mui/material';
import AuthShell from '../auth/AuthShell';
import AuthScreen from '../auth/AuthScreen';
import OnboardingScreen from './OnboardingScreen';
import { authCardSx, primaryButtonSx } from './authCard';
import { useUserContext } from '../../context/UserContext';
import { rememberInviteCode } from '../../utils/pendingInvite';

/**
 * /join/:code - the shareable invite link. Whatever state the visitor is in:
 * signed out -> sign in first (the code is kept for the detour), no profile -> straight to the
 * join step, request already sent -> the waiting screen, already in a group -> say so.
 */
export default function JoinPage() {
  const { code = '' } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const { authLoading, authUser, selectedUser, pendingRequest, refreshMe } = useUserContext();

  useEffect(() => {
    if (code) rememberInviteCode(code);
  }, [code]);

  if (authLoading) {
    return (
      <AuthShell title="Join a group">
        <CircularProgress sx={{ color: '#fff' }} />
      </AuthShell>
    );
  }

  if (!authUser) {
    return (
      <AuthScreen
        title="You're invited"
        subtitle="Sign in or create an account to join the group."
        callbackURL={`/join/${encodeURIComponent(code)}`}
        showDemoAccounts={false}
        onSuccess={() => void refreshMe()}
      />
    );
  }

  if (selectedUser) {
    return (
      <AuthShell title="You're already in a group">
        <Paper elevation={0} sx={authCardSx}>
          <Typography variant="body1">
            This invite link is for joining a group, and you already have a profile in one. Nothing
            more to do here.
          </Typography>
          <Box>
            <Button
              fullWidth
              variant="contained"
              size="large"
              onClick={() => navigate('/dashboard', { replace: true })}
              sx={primaryButtonSx}
            >
              Go to my goals
            </Button>
          </Box>
        </Paper>
      </AuthShell>
    );
  }

  if (pendingRequest) return <Navigate to="/" replace />;

  return <OnboardingScreen initialCode={code} />;
}
