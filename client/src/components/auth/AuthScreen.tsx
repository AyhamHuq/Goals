import React, { useEffect, useState } from 'react';
import { Alert, Box, Button, Divider, TextField, Typography } from '@mui/material';
import AuthShell from './AuthShell';
import DemoAccountPicker from './DemoAccountPicker';
import ForgotPasswordScreen from './ForgotPasswordScreen';
import { takeOAuthError } from './oauthErrors';
import { COLORS } from '../../theme/tokens';
import { authClient } from '../../lib/authClient';
import { DemoAccount, getAuthConfig } from '../../api/auth';
import { SegmentedControl } from '../shared/ui';
import { GoogleIcon } from '../shell/icons';
import { useIsDesktop } from '../shell/shell';

const DEFAULT_TITLE = 'Family Goals';
const DEFAULT_SUBTITLE = 'Track what matters, together.';

type Mode = 'signin' | 'signup';

const MIN_PASSWORD_LENGTH = 8;

interface AuthScreenProps {
  title?: string;
  subtitle?: string;
  /** Where Google sends the browser back to after consent (same-origin path or URL). */
  callbackURL?: string;
  defaultMode?: Mode;
  /** Show the "Try as..." row when the server offers demo accounts (not wanted on /claim). */
  showDemoAccounts?: boolean;
  /** Awaited, so the form keeps showing progress until the app has picked up the new session. */
  onSuccess?: () => void | Promise<void>;
  /** One-off success message above the form (e.g. after a password reset). */
  notice?: string;
}

export default function AuthScreen({
  title = DEFAULT_TITLE,
  subtitle = DEFAULT_SUBTITLE,
  callbackURL = '/',
  defaultMode = 'signin',
  showDemoAccounts = true,
  onSuccess,
  notice,
}: AuthScreenProps) {
  const isDesktop = useIsDesktop();
  const [mode, setMode] = useState<Mode>(defaultMode);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [passwordReset, setPasswordReset] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  // A failed Google sign-in lands back here with ?error=<code>
  const [error, setError] = useState<string | null>(takeOAuthError);
  const [googleEnabled, setGoogleEnabled] = useState(false);
  const [demoAccounts, setDemoAccounts] = useState<DemoAccount[]>([]);
  const [demoPassword, setDemoPassword] = useState('');

  useEffect(() => {
    let cancelled = false;
    getAuthConfig()
      .then((cfg) => {
        if (cancelled) return;
        setGoogleEnabled(cfg.google);
        setPasswordReset(Boolean(cfg.passwordReset));
        if (cfg.quickLogin && cfg.demoAccounts?.length && cfg.demoPassword) {
          setDemoAccounts(cfg.demoAccounts);
          setDemoPassword(cfg.demoPassword);
        }
      })
      .catch(() => {
        /* email + password always works, so a failed probe just hides the Google button */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Going Back from Google restores this page from the back-forward cache exactly as it was left:
  // busy, waiting on a redirect that already happened. Free the form again.
  useEffect(() => {
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) setBusy(false);
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, []);

  const isSignUp = mode === 'signup';
  const canSubmit =
    email.trim() !== '' && password !== '' && (!isSignUp || name.trim() !== '') && !busy;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    if (isSignUp && password.length < MIN_PASSWORD_LENGTH) {
      setError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = isSignUp
        ? await authClient.signUp.email({ email: email.trim(), password, name: name.trim() })
        : await authClient.signIn.email({ email: email.trim(), password });
      if (result.error) {
        setError(result.error.message || 'Something went wrong. Please try again.');
      } else {
        await onSuccess?.();
      }
    } catch {
      setError('Could not reach the server. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleGoogle = async () => {
    setBusy(true);
    setError(null);
    try {
      // Redirects away on success, so there is nothing to do afterwards. On failure Better Auth
      // sends the browser back to this same page with ?error=<code> instead of its own error page.
      await authClient.signIn.social({
        provider: 'google',
        callbackURL,
        errorCallbackURL: window.location.pathname,
      });
    } catch {
      setError('Could not start Google sign-in. Try email and password instead.');
      setBusy(false);
    }
  };

  // "Try as...": a real email + password sign-in with the shared demo password
  const handleDemo = async (account: DemoAccount) => {
    setBusy(true);
    setError(null);
    try {
      const result = await authClient.signIn.email({
        email: account.email,
        password: demoPassword,
      });
      if (result.error) {
        setError(result.error.message || 'Could not sign in as that demo user.');
      } else {
        await onSuccess?.();
      }
    } catch {
      setError('Could not reach the server. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  const switchMode = (value: Mode) => {
    setMode(value);
    setError(null);
  };

  if (forgotOpen) {
    return <ForgotPasswordScreen passwordReset={passwordReset} onBack={() => setForgotOpen(false)} />;
  }

  // The desktop hero already carries the brand line, so the form gets a plainer greeting
  const usesDefaults = title === DEFAULT_TITLE && subtitle === DEFAULT_SUBTITLE;
  const shownTitle = isDesktop && usesDefaults ? (isSignUp ? 'Create your account' : 'Welcome back') : title;
  const shownSubtitle =
    isDesktop && usesDefaults ? (isSignUp ? 'Then start a group or join your family’s.' : "Sign in to see today's goals.") : subtitle;

  return (
    <AuthShell title={shownTitle} subtitle={shownSubtitle}>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
        <SegmentedControl<Mode>
          ariaLabel="Sign in or create account"
          fullWidth
          options={[
            { value: 'signin', label: 'Sign in' },
            { value: 'signup', label: 'Create account' },
          ]}
          value={mode}
          onChange={switchMode}
          sx={{ alignSelf: 'stretch' }}
        />

        <Box component="form" onSubmit={handleSubmit} noValidate sx={{ display: 'grid', gap: 2 }}>
          {notice && !error && (
            <Alert severity="success" role="status">
              {notice}
            </Alert>
          )}
          {error && (
            <Alert severity="error" role="alert">
              {error}
            </Alert>
          )}

          {isSignUp && (
            <TextField
              label="Display name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="name"
              fullWidth
              required
            />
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
          <TextField
            label="Password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={isSignUp ? 'new-password' : 'current-password'}
            helperText={isSignUp ? `At least ${MIN_PASSWORD_LENGTH} characters` : undefined}
            fullWidth
            required
          />
          {!isSignUp && (
            <Box sx={{ mt: -1, display: 'flex', justifyContent: 'flex-end' }}>
              <Button
                variant="text"
                size="small"
                onClick={() => setForgotOpen(true)}
                sx={{ color: COLORS.ink, px: 0.5 }}
              >
                Forgot password?
              </Button>
            </Box>
          )}

          <Button type="submit" variant="contained" size="large" disabled={!canSubmit} sx={{ mt: 0.5 }}>
            {busy ? 'Please wait…' : isSignUp ? 'Create account' : 'Sign in'}
          </Button>

          {googleEnabled && (
            <>
              <Divider sx={{ '&::before, &::after': { borderColor: COLORS.control } }}>
                <Typography variant="caption" color="text.secondary">
                  or
                </Typography>
              </Divider>
              <Button variant="outlined" size="large" startIcon={<GoogleIcon />} onClick={handleGoogle} disabled={busy}>
                Continue with Google
              </Button>
            </>
          )}
        </Box>
      </Box>

      {showDemoAccounts && demoAccounts.length > 0 && (
        <DemoAccountPicker accounts={demoAccounts} disabled={busy} onPick={handleDemo} />
      )}
    </AuthShell>
  );
}
