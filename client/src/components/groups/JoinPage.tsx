import React, { useEffect, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { Box, Button, CircularProgress, Typography } from '@mui/material';
import AuthShell from '../auth/AuthShell';
import AuthScreen from '../auth/AuthScreen';
import OnboardingScreen from './OnboardingScreen';
import { primaryButtonSx } from './authCard';
import { useUserContext } from '../../context/UserContext';
import { rememberInviteCode } from '../../utils/pendingInvite';
import { lookupGroup, GroupPreview } from '../../api/groups';
import { CARD_SX, COLORS } from '../../theme/tokens';

/** What a signed-out visitor sees first: which group invited them, then sign in or sign up. */
function InviteLanding({ code, onContinue }: { code: string; onContinue: (mode: 'signin' | 'signup') => void }) {
  const [group, setGroup] = useState<GroupPreview | null>(null);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    let cancelled = false;
    lookupGroup(code)
      .then((g) => !cancelled && setGroup(g))
      .catch(() => {})
      .finally(() => !cancelled && setChecked(true));
    return () => {
      cancelled = true;
    };
  }, [code]);

  return (
    <AuthShell title={group ? `Join ${group.name} on Family Goals` : 'Join a group on Family Goals'} subtitle="You're invited">
      {checked && (
        <Box component="section" aria-label="Group preview" sx={{ ...CARD_SX, p: 2.25, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
          {group && (
            <Typography sx={{ fontSize: 14, color: COLORS.muted }}>
              {group.member_count} {group.member_count === 1 ? 'member' : 'members'}
            </Typography>
          )}
          <Typography sx={{ fontSize: 15, lineHeight: 1.5 }}>
            They set monthly goals, log a little each day, and cheer each other on. An admin will approve your request.
          </Typography>
        </Box>
      )}
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        <Typography sx={{ fontSize: 14, color: COLORS.muted, textAlign: 'center' }}>Sign in or create an account to join the group.</Typography>
        <Button variant="contained" size="large" onClick={() => onContinue('signup')} sx={primaryButtonSx}>
          Create account
        </Button>
        <Button variant="outlined" size="large" onClick={() => onContinue('signin')} sx={primaryButtonSx}>
          I already have an account
        </Button>
      </Box>
    </AuthShell>
  );
}

/**
 * /join/:code - the shareable invite link. Whatever state the visitor is in:
 * signed out -> who invited them, then sign in (the code is kept for the detour), no profile ->
 * straight to the join step, request already sent -> the waiting screen, already in a group -> say so.
 */
export default function JoinPage() {
  const { code = '' } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const { authLoading, authUser, selectedUser, pendingRequest, refreshMe } = useUserContext();
  const [authMode, setAuthMode] = useState<'signin' | 'signup' | null>(null);

  useEffect(() => {
    if (code) rememberInviteCode(code);
  }, [code]);

  if (authLoading) {
    return (
      <AuthShell title="Join a group">
        <CircularProgress />
      </AuthShell>
    );
  }

  if (!authUser) {
    if (!authMode) return <InviteLanding code={code} onContinue={setAuthMode} />;
    return (
      <AuthScreen
        title="You're invited"
        subtitle="Sign in or create an account to join the group."
        defaultMode={authMode}
        callbackURL={`/join/${encodeURIComponent(code)}`}
        showDemoAccounts={false}
        onSuccess={() => void refreshMe()}
      />
    );
  }

  if (selectedUser) {
    return (
      <AuthShell title="You're already in a group">
        <Typography sx={{ fontSize: 15, lineHeight: 1.5 }}>
          This invite link is for joining a group, and you already have a profile in one. Nothing more to do here.
        </Typography>
        <Button fullWidth variant="contained" size="large" onClick={() => navigate('/dashboard', { replace: true })} sx={primaryButtonSx}>
          Go to my goals
        </Button>
      </AuthShell>
    );
  }

  if (pendingRequest) return <Navigate to="/" replace />;

  return <OnboardingScreen initialCode={code} />;
}
