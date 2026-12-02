import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi, describe, it, expect, beforeEach } from 'vitest';

const signInEmail = vi.fn();
const signUpEmail = vi.fn();
const signInSocial = vi.fn();
const getAuthConfig = vi.fn();

vi.mock('../../../lib/authClient', () => ({
  authClient: {
    signIn: {
      email: (args: unknown) => signInEmail(args),
      social: (args: unknown) => signInSocial(args),
    },
    signUp: { email: (args: unknown) => signUpEmail(args) },
  },
}));
vi.mock('../../../api/auth', () => ({
  getAuthConfig: () => getAuthConfig(),
}));

import AuthScreen from '../AuthScreen';

beforeEach(() => {
  signInEmail.mockReset();
  signUpEmail.mockReset();
  signInSocial.mockReset();
  getAuthConfig.mockReset();
  getAuthConfig.mockResolvedValue({ google: false });
});

describe('AuthScreen', () => {
  it('signs in with email and password', async () => {
    const onSuccess = vi.fn();
    signInEmail.mockResolvedValue({ data: {}, error: null });
    render(<AuthScreen onSuccess={onSuccess} />);

    await userEvent.type(screen.getByLabelText(/email/i), ' a@example.com ');
    await userEvent.type(screen.getByLabelText(/password/i), 'hunter2hunter2');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in', exact: true }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(signInEmail).toHaveBeenCalledWith({
      email: 'a@example.com',
      password: 'hunter2hunter2',
    });
  });

  it('shows the server error message when sign-in fails', async () => {
    signInEmail.mockResolvedValue({ data: null, error: { message: 'Invalid email or password' } });
    render(<AuthScreen />);

    await userEvent.type(screen.getByLabelText(/email/i), 'a@example.com');
    await userEvent.type(screen.getByLabelText(/password/i), 'wrongwrong');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in', exact: true }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password');
  });

  it('creates an account with a display name', async () => {
    signUpEmail.mockResolvedValue({ data: {}, error: null });
    render(<AuthScreen />);

    await userEvent.click(screen.getByRole('tab', { name: 'Create account' }));
    await userEvent.type(screen.getByLabelText(/display name/i), 'Alice');
    await userEvent.type(screen.getByLabelText(/email/i), 'a@example.com');
    await userEvent.type(screen.getByLabelText(/password/i), 'hunter2hunter2');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));

    await waitFor(() => expect(signUpEmail).toHaveBeenCalled());
    expect(signUpEmail).toHaveBeenCalledWith({
      email: 'a@example.com',
      password: 'hunter2hunter2',
      name: 'Alice',
    });
  });

  it('rejects short passwords on sign-up before calling the server', async () => {
    render(<AuthScreen defaultMode="signup" />);

    await userEvent.type(screen.getByLabelText(/display name/i), 'Alice');
    await userEvent.type(screen.getByLabelText(/email/i), 'a@example.com');
    await userEvent.type(screen.getByLabelText(/password/i), 'short');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/at least 8 characters/i);
    expect(signUpEmail).not.toHaveBeenCalled();
  });

  it('disables submit until the form is filled in', async () => {
    render(<AuthScreen />);
    expect(screen.getByRole('button', { name: 'Sign in', exact: true })).toBeDisabled();
  });

  it('hides the Google button when Google is not configured', async () => {
    render(<AuthScreen />);
    await waitFor(() => expect(getAuthConfig).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: /continue with google/i })).not.toBeInTheDocument();
  });

  it('shows the Google button when configured and sends the user back to callbackURL', async () => {
    window.history.replaceState({}, '', '/claim/abc');
    getAuthConfig.mockResolvedValue({ google: true });
    signInSocial.mockResolvedValue({});
    render(<AuthScreen callbackURL="/claim/abc" />);

    const google = await screen.findByRole('button', { name: /continue with google/i });
    await userEvent.click(google);

    // Failures come back to this same page rather than Better Auth's bare error page
    expect(signInSocial).toHaveBeenCalledWith({
      provider: 'google',
      callbackURL: '/claim/abc',
      errorCallbackURL: '/claim/abc',
    });
  });
});

describe('AuthScreen Google sign-in errors', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/');
  });

  it('explains an email that already has a password login, and clears it from the URL', () => {
    window.history.replaceState({}, '', '/join/ABCD2345?error=account_not_linked&error_description=x');
    render(<AuthScreen />);

    expect(screen.getByRole('alert')).toHaveTextContent(/already has an account with a password/i);
    expect(window.location.pathname).toBe('/join/ABCD2345');
    expect(window.location.search).toBe('');
  });

  it('says so when the user cancels on Google', () => {
    window.history.replaceState({}, '', '/?error=access_denied');
    render(<AuthScreen />);

    expect(screen.getByRole('alert')).toHaveTextContent(/cancelled/i);
  });

  it('falls back to a general message for other codes', () => {
    window.history.replaceState({}, '', '/?error=unable_to_get_user_info');
    render(<AuthScreen />);

    expect(screen.getByRole('alert')).toHaveTextContent(/didn't work/i);
  });

  it('shows nothing without an error code', () => {
    render(<AuthScreen />);

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('AuthScreen forgot password', () => {
  it('shows a "Forgot password?" link on the sign-in form only', async () => {
    render(<AuthScreen />);
    expect(screen.getByRole('button', { name: 'Forgot password?' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Create account' }));
    expect(screen.queryByRole('button', { name: 'Forgot password?' })).not.toBeInTheDocument();
  });

  it('opens the reset form when the server can send email', async () => {
    getAuthConfig.mockResolvedValue({ google: false, passwordReset: true });
    render(<AuthScreen />);
    await waitFor(() => expect(getAuthConfig).toHaveBeenCalled());

    await userEvent.click(screen.getByRole('button', { name: 'Forgot password?' }));

    expect(await screen.findByRole('button', { name: /send reset link/i })).toBeInTheDocument();
  });

  it('explains the claim-link fallback when email is not configured', async () => {
    getAuthConfig.mockResolvedValue({ google: false, passwordReset: false });
    render(<AuthScreen />);
    await waitFor(() => expect(getAuthConfig).toHaveBeenCalled());

    await userEvent.click(screen.getByRole('button', { name: 'Forgot password?' }));

    expect(await screen.findByText(/ask your group admin for a new claim link/i)).toBeInTheDocument();
  });

  it('returns to the sign-in form', async () => {
    render(<AuthScreen />);
    await userEvent.click(screen.getByRole('button', { name: 'Forgot password?' }));
    await userEvent.click(await screen.findByRole('button', { name: /back to sign in/i }));
    expect(screen.getByRole('button', { name: 'Sign in', exact: true })).toBeInTheDocument();
  });

  it('shows a success notice (e.g. after a password reset)', () => {
    render(<AuthScreen notice="Password updated. Sign in with your new password." />);
    expect(screen.getByRole('status')).toHaveTextContent(/password updated/i);
  });
});

describe('AuthScreen demo accounts ("Try as...")', () => {
  const demoConfig = {
    google: false,
    quickLogin: true,
    demoPassword: 'demo-password',
    demoAccounts: [
      { display_name: 'Alex', email: 'alex@demo.local', avatar_color: '#1976d2' },
      { display_name: 'Jordan', email: 'jordan@demo.local', avatar_color: '#388e3c' },
    ],
  };

  it('does not show the row on a normal deployment', async () => {
    render(<AuthScreen />);
    await waitFor(() => expect(getAuthConfig).toHaveBeenCalled());
    expect(screen.queryByText(/try as/i)).not.toBeInTheDocument();
  });

  it('shows one avatar per demo account when quick login is on', async () => {
    getAuthConfig.mockResolvedValue(demoConfig);
    render(<AuthScreen />);
    expect(await screen.findByRole('button', { name: 'Try as Alex' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try as Jordan' })).toBeInTheDocument();
  });

  it('signs in with the demo password in one tap', async () => {
    const onSuccess = vi.fn();
    getAuthConfig.mockResolvedValue(demoConfig);
    signInEmail.mockResolvedValue({ data: {}, error: null });
    render(<AuthScreen onSuccess={onSuccess} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Try as Jordan' }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(signInEmail).toHaveBeenCalledWith({
      email: 'jordan@demo.local',
      password: 'demo-password',
    });
  });

  it('shows the error when the demo sign-in fails', async () => {
    getAuthConfig.mockResolvedValue(demoConfig);
    signInEmail.mockResolvedValue({ data: null, error: { message: 'Invalid email or password' } });
    render(<AuthScreen />);

    await userEvent.click(await screen.findByRole('button', { name: 'Try as Alex' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password');
  });

  it('can be hidden (the claim page does not want it)', async () => {
    getAuthConfig.mockResolvedValue(demoConfig);
    render(<AuthScreen showDemoAccounts={false} />);
    await waitFor(() => expect(getAuthConfig).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: /try as/i })).not.toBeInTheDocument();
  });

  it('ignores a config that lists accounts without turning quick login on', async () => {
    getAuthConfig.mockResolvedValue({ ...demoConfig, quickLogin: false });
    render(<AuthScreen />);
    await waitFor(() => expect(getAuthConfig).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: /try as/i })).not.toBeInTheDocument();
  });
});

describe('AuthScreen while signing in', () => {
  it('keeps showing progress until onSuccess has finished, not just the sign-in call', async () => {
    // onSuccess re-reads /api/me; until that answers the form must not look idle again
    let finish: () => void = () => {};
    const onSuccess = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    signInEmail.mockResolvedValue({ data: {}, error: null });
    render(<AuthScreen onSuccess={onSuccess} />);

    await userEvent.type(screen.getByLabelText(/email/i), 'a@example.com');
    await userEvent.type(screen.getByLabelText(/password/i), 'hunter2hunter2');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in', exact: true }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(screen.getByRole('button', { name: 'Please wait…' })).toBeDisabled();

    await act(async () => finish());
    expect(screen.getByRole('button', { name: 'Sign in', exact: true })).toBeEnabled();
  });

  it('frees the form again when the page comes back from the back-forward cache mid Google sign-in', async () => {
    // Going Back from Google restores this page as it was left: waiting on a redirect that is gone
    getAuthConfig.mockResolvedValue({ google: true });
    signInSocial.mockReturnValue(new Promise(() => {}));
    render(<AuthScreen />);

    const google = await screen.findByRole('button', { name: /continue with google/i });
    await userEvent.click(google);
    expect(google).toBeDisabled();

    act(() => {
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    });
    expect(google).toBeEnabled();
  });
});
