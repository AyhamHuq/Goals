import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi, describe, it, expect, beforeEach } from 'vitest';

const requestPasswordReset = vi.fn();

vi.mock('../../../lib/authClient', () => ({
  authClient: {
    requestPasswordReset: (args: unknown) => requestPasswordReset(args),
  },
}));

import ForgotPasswordScreen from '../ForgotPasswordScreen';

beforeEach(() => {
  requestPasswordReset.mockReset();
});

describe('ForgotPasswordScreen (email enabled)', () => {
  it('requests a reset link that returns to /reset-password', async () => {
    requestPasswordReset.mockResolvedValue({ data: { status: true }, error: null });
    render(<ForgotPasswordScreen passwordReset onBack={vi.fn()} />);

    await userEvent.type(screen.getByLabelText(/email/i), ' a@example.com ');
    await userEvent.click(screen.getByRole('button', { name: /send reset link/i }));

    expect(requestPasswordReset).toHaveBeenCalledWith({
      email: 'a@example.com',
      redirectTo: '/reset-password',
    });
  });

  it('shows the same message whether or not the account exists', async () => {
    requestPasswordReset.mockResolvedValue({ data: { status: true }, error: null });
    render(<ForgotPasswordScreen passwordReset onBack={vi.fn()} />);
    await userEvent.type(screen.getByLabelText(/email/i), 'known@example.com');
    await userEvent.click(screen.getByRole('button', { name: /send reset link/i }));
    expect(await screen.findByText(/if an account exists, we've emailed a link/i)).toBeInTheDocument();
  });

  it('still shows the neutral message when the server reports an error for that email', async () => {
    requestPasswordReset.mockResolvedValue({
      data: null,
      error: { status: 400, message: 'User not found' },
    });
    render(<ForgotPasswordScreen passwordReset onBack={vi.fn()} />);
    await userEvent.type(screen.getByLabelText(/email/i), 'nobody@example.com');
    await userEvent.click(screen.getByRole('button', { name: /send reset link/i }));

    expect(await screen.findByText(/if an account exists, we've emailed a link/i)).toBeInTheDocument();
    expect(screen.queryByText(/user not found/i)).not.toBeInTheDocument();
  });

  it('tells the user to slow down when rate limited', async () => {
    requestPasswordReset.mockResolvedValue({
      data: null,
      error: { status: 429, message: 'Too many requests' },
    });
    render(<ForgotPasswordScreen passwordReset onBack={vi.fn()} />);
    await userEvent.type(screen.getByLabelText(/email/i), 'a@example.com');
    await userEvent.click(screen.getByRole('button', { name: /send reset link/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/too many/i);
  });

  it('shows an error when the server is unreachable', async () => {
    requestPasswordReset.mockRejectedValue(new Error('network'));
    render(<ForgotPasswordScreen passwordReset onBack={vi.fn()} />);
    await userEvent.type(screen.getByLabelText(/email/i), 'a@example.com');
    await userEvent.click(screen.getByRole('button', { name: /send reset link/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not reach the server/i);
  });

  it('disables the button until an email is entered', () => {
    render(<ForgotPasswordScreen passwordReset onBack={vi.fn()} />);
    expect(screen.getByRole('button', { name: /send reset link/i })).toBeDisabled();
  });

  it('goes back to sign-in', async () => {
    const onBack = vi.fn();
    render(<ForgotPasswordScreen passwordReset onBack={onBack} />);
    await userEvent.click(screen.getByRole('button', { name: /back to sign in/i }));
    expect(onBack).toHaveBeenCalled();
  });
});

describe('ForgotPasswordScreen (email not configured)', () => {
  it('points at the group admin and claim link instead of a form', async () => {
    const onBack = vi.fn();
    render(<ForgotPasswordScreen passwordReset={false} onBack={onBack} />);

    expect(
      screen.getByText(
        /ask your group admin for a new claim link\. it lets you set up a new login for your profile\./i,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText(/email/i)).not.toBeInTheDocument();
    expect(requestPasswordReset).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: /back to sign in/i }));
    expect(onBack).toHaveBeenCalled();
  });
});
