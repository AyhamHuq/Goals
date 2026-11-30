import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Alert, Box, Button, CircularProgress } from '@mui/material';
import axios from 'axios';
import AuthShell from './AuthShell';
import AuthScreen from './AuthScreen';
import { authClient } from '../../lib/authClient';
import { claimProfile } from '../../api/auth';
import { useUserContext } from '../../context/UserContext';

function claimErrorMessage(err: unknown): string {
  const status = axios.isAxiosError(err) ? err.response?.status : undefined;
  switch (status) {
    case 404:
      return "This claim link isn't valid. Make sure you opened the whole link.";
    case 410:
      return 'This claim link has expired or was already used. Ask for a new one.';
    case 409:
      return 'This login is already linked to a different profile. Sign in with another account, or ask for a new link.';
    default:
      return 'Something went wrong while claiming your profile. Please try again.';
  }
}

/**
 * /claim/:token — attaches a sign-in to an existing profile. Signed-out visitors get the
 * sign-in / create-account form; once a session exists the token is redeemed exactly once.
 */
export default function ClaimPage() {
  const { token = '' } = useParams<{ token: string }>();
  const navigate = useNavigate();
  const { refreshMe } = useUserContext();
  const { data: session, isPending } = authClient.useSession();
  const [error, setError] = useState<string | null>(null);
  // Tokens are single-use, so guard against React StrictMode / re-render double calls.
  const redeemed = useRef<string | null>(null);

  const signedIn = Boolean(session);

  useEffect(() => {
    if (isPending || !signedIn || redeemed.current === token) return;
    redeemed.current = token;
    claimProfile(token)
      // The profile now has a login: re-read /api/me so the app sees the member before routing
      .then(() => refreshMe())
      .then(() => navigate('/dashboard', { replace: true }))
      .catch((err) => setError(claimErrorMessage(err)));
  }, [isPending, signedIn, token, refreshMe, navigate]);

  if (error) {
    return (
      <AuthShell title="Claim your profile">
        <Box sx={{ width: '100%', display: 'grid', gap: 2 }}>
          <Alert severity="error" role="alert">
            {error}
          </Alert>
          <Button
            variant="contained"
            size="large"
            onClick={() => navigate('/')}
            sx={{ py: 1.5, fontWeight: 800, borderRadius: 3, bgcolor: '#fff', color: '#6C5CE7' }}
          >
            Back to the start
          </Button>
        </Box>
      </AuthShell>
    );
  }

  if (isPending || signedIn) {
    return (
      <AuthShell
        title="Claim your profile"
        subtitle={signedIn ? 'Linking your profile…' : undefined}
      >
        <CircularProgress sx={{ color: '#fff' }} />
      </AuthShell>
    );
  }

  return (
    <AuthScreen
      title="Claim your profile"
      subtitle="Sign in or create an account to keep your goals and history."
      callbackURL={`/claim/${encodeURIComponent(token)}`}
      showDemoAccounts={false}
    />
  );
}
