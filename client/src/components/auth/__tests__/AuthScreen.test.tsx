import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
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
    getAuthConfig.mockResolvedValue({ google: true });
    signInSocial.mockResolvedValue({});
    render(<AuthScreen callbackURL="/claim/abc" />);

    const google = await screen.findByRole('button', { name: /continue with google/i });
    await userEvent.click(google);

    expect(signInSocial).toHaveBeenCalledWith({ provider: 'google', callbackURL: '/claim/abc' });
  });
});
