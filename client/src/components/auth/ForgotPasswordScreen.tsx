import React, { useState } from 'react';
import { Alert, Box, Button, Paper, TextField, Typography } from '@mui/material';
import AuthShell from './AuthShell';
import { authClient } from '../../lib/authClient';
import { COLORS } from '../../theme/tokens';

interface ForgotPasswordScreenProps {
  /** Server can send email (GET /api/auth-config passwordReset). Otherwise explain the fallback. */
  passwordReset: boolean;
  onBack: () => void;
}

const FALLBACK_MESSAGE =
  'Ask your group admin for a new claim link. It lets you set up a new login for your profile.';

const cardSx = {
  width: '100%',
  borderRadius: 4,
  p: 2.5,
  display: 'grid',
  gap: 2,
  boxShadow: '0 12px 40px rgba(0,0,0,0.25)',
} as const;

/**
 * "Forgot password?" - emails a reset link when the server has email configured; otherwise
 * points at the claim-link fallback. The confirmation never says whether an account exists.
 */
export default function ForgotPasswordScreen({ passwordReset, onBack }: ForgotPasswordScreenProps) {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canSubmit = email.trim() !== '' && !busy;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    try {
      const result = await authClient.requestPasswordReset({
        email: email.trim(),
        redirectTo: '/reset-password',
      });
      if (result.error?.status === 429) {
        setError('Too many attempts. Please wait a minute and try again.');
      } else {
        // Same answer for every address (and for any other server-side error), so this form
        // can't be used to find out who has an account.
        setSent(true);
      }
    } catch {
      setError('Could not reach the server. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  const backButton = (
    <Button variant="text" onClick={onBack} sx={{ fontWeight: 700, color: COLORS.primary }}>
      Back to sign in
    </Button>
  );

  return (
    <AuthShell title="Forgot password?" subtitle="We'll help you get back in.">
      <Paper elevation={0} sx={cardSx}>
        {!passwordReset ? (
          <>
            <Typography variant="body1">{FALLBACK_MESSAGE}</Typography>
            {backButton}
          </>
        ) : sent ? (
          <>
            <Alert severity="success">
              If an account exists, we&apos;ve emailed a link to reset the password. It works for one
              hour.
            </Alert>
            {backButton}
          </>
        ) : (
          <Box component="form" onSubmit={handleSubmit} noValidate sx={{ display: 'grid', gap: 2 }}>
            <Typography variant="body2" color="text.secondary">
              Enter the email you signed up with and we&apos;ll send you a link to choose a new
              password.
            </Typography>
            {error && (
              <Alert severity="error" role="alert">
                {error}
              </Alert>
            )}
            <TextField
              label="Email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              inputProps={{ inputMode: 'email', autoCapitalize: 'none', autoCorrect: 'off' }}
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
              {busy ? 'Please wait…' : 'Send reset link'}
            </Button>
            {backButton}
          </Box>
        )}
      </Paper>
    </AuthShell>
  );
}
