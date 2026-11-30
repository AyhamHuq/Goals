import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Alert, Box, Button, Paper, TextField } from '@mui/material';
import AuthShell from './AuthShell';
import { authClient } from '../../lib/authClient';
import { COLORS } from '../../theme/tokens';

const MIN_PASSWORD_LENGTH = 8;

const INVALID_LINK_MESSAGE =
  'This reset link is invalid or has expired. Request a new one from the sign-in screen.';

const cardSx = {
  width: '100%',
  borderRadius: 4,
  p: 2.5,
  display: 'grid',
  gap: 2,
  boxShadow: '0 12px 40px rgba(0,0,0,0.25)',
} as const;

/**
 * /reset-password - the page the emailed link lands on (works signed out). Better Auth
 * redirects here with ?token=... for a valid link or ?error=INVALID_TOKEN for a bad or expired one.
 */
export default function ResetPasswordPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const token = params.get('token');
  const linkError = params.get('error');

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tokenRejected, setTokenRejected] = useState(false);

  const backToSignIn = () => navigate('/', { replace: true });

  if (!token || linkError || tokenRejected) {
    return (
      <AuthShell title="Reset password">
        <Paper elevation={0} sx={cardSx}>
          <Alert severity="error" role="alert">
            {INVALID_LINK_MESSAGE}
          </Alert>
          <Button
            variant="contained"
            size="large"
            onClick={backToSignIn}
            sx={{ py: 1.5, fontWeight: 800, borderRadius: 3, bgcolor: COLORS.primary }}
          >
            Back to sign in
          </Button>
        </Paper>
      </AuthShell>
    );
  }

  const canSubmit = password !== '' && confirm !== '' && !busy;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }
    if (password !== confirm) {
      setError("The passwords don't match.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await authClient.resetPassword({ newPassword: password, token });
      if (result.error) {
        if (result.error.code === 'INVALID_TOKEN' || /token/i.test(result.error.message ?? '')) {
          setTokenRejected(true);
        } else {
          setError(result.error.message || 'Something went wrong. Please try again.');
        }
      } else {
        navigate('/', {
          replace: true,
          state: { notice: 'Password updated. Sign in with your new password.' },
        });
      }
    } catch {
      setError('Could not reach the server. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title="Reset password" subtitle="Choose a new password.">
      <Paper elevation={0} sx={cardSx}>
        <Box component="form" onSubmit={handleSubmit} noValidate sx={{ display: 'grid', gap: 2 }}>
          {error && (
            <Alert severity="error" role="alert">
              {error}
            </Alert>
          )}
          <TextField
            label="New password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            helperText={`At least ${MIN_PASSWORD_LENGTH} characters`}
            fullWidth
            required
          />
          <TextField
            label="Confirm new password"
            type="password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            autoComplete="new-password"
            fullWidth
            required
          />
          <Button
            type="submit"
            variant="contained"
            size="large"
            disabled={!canSubmit}
            sx={{
              py: 1.5,
              fontWeight: 800,
              borderRadius: 3,
              bgcolor: COLORS.primary,
              '&:hover': { bgcolor: '#5A4BD1' },
            }}
          >
            {busy ? 'Please wait…' : 'Set new password'}
          </Button>
          <Button variant="text" onClick={backToSignIn} sx={{ fontWeight: 700, color: COLORS.primary }}>
            Back to sign in
          </Button>
        </Box>
      </Paper>
    </AuthShell>
  );
}
