import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { vi, describe, it, expect, beforeEach } from 'vitest';

const resetPassword = vi.fn();

vi.mock('../../../lib/authClient', () => ({
  authClient: {
    resetPassword: (args: unknown) => resetPassword(args),
  },
}));

import ResetPasswordPage from '../ResetPasswordPage';

function Home() {
  const { state } = useLocation();
  return <div>start page {(state as { notice?: string } | null)?.notice}</div>;
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/" element={<Home />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  resetPassword.mockReset();
});

describe('ResetPasswordPage', () => {
  it('sets the new password with the token from the link and goes to sign-in with a message', async () => {
    resetPassword.mockResolvedValue({ data: { status: true }, error: null });
    renderAt('/reset-password?token=tok123');

    await userEvent.type(screen.getByLabelText(/^new password/i), 'brand-new-pass');
    await userEvent.type(screen.getByLabelText(/^confirm new password/i), 'brand-new-pass');
    await userEvent.click(screen.getByRole('button', { name: /set new password/i }));

    await waitFor(() =>
      expect(resetPassword).toHaveBeenCalledWith({
        newPassword: 'brand-new-pass',
        token: 'tok123',
      }),
    );
    expect(await screen.findByText(/start page/)).toHaveTextContent(/password updated/i);
  });

  it('does not call the server when the passwords differ', async () => {
    renderAt('/reset-password?token=tok123');

    await userEvent.type(screen.getByLabelText(/^new password/i), 'brand-new-pass');
    await userEvent.type(screen.getByLabelText(/^confirm new password/i), 'something-else');
    await userEvent.click(screen.getByRole('button', { name: /set new password/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/don't match/i);
    expect(resetPassword).not.toHaveBeenCalled();
  });

  it('rejects a password shorter than 8 characters', async () => {
    renderAt('/reset-password?token=tok123');

    await userEvent.type(screen.getByLabelText(/^new password/i), 'short');
    await userEvent.type(screen.getByLabelText(/^confirm new password/i), 'short');
    await userEvent.click(screen.getByRole('button', { name: /set new password/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/at least 8 characters/i);
    expect(resetPassword).not.toHaveBeenCalled();
  });

  it('explains an invalid or expired link when the server rejects the token', async () => {
    resetPassword.mockResolvedValue({
      data: null,
      error: { status: 400, code: 'INVALID_TOKEN', message: 'Invalid token' },
    });
    renderAt('/reset-password?token=old');

    await userEvent.type(screen.getByLabelText(/^new password/i), 'brand-new-pass');
    await userEvent.type(screen.getByLabelText(/^confirm new password/i), 'brand-new-pass');
    await userEvent.click(screen.getByRole('button', { name: /set new password/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/invalid or has expired/i);
    expect(screen.getByRole('button', { name: /back to sign in/i })).toBeInTheDocument();
  });

  it('shows the invalid-link message straight away when Better Auth redirects with ?error', () => {
    renderAt('/reset-password?error=INVALID_TOKEN');
    expect(screen.getByRole('alert')).toHaveTextContent(/invalid or has expired/i);
    expect(screen.queryByLabelText(/^new password/i)).not.toBeInTheDocument();
  });

  it('shows the invalid-link message when there is no token', () => {
    renderAt('/reset-password');
    expect(screen.getByRole('alert')).toHaveTextContent(/invalid or has expired/i);
  });

  it('shows a generic error when the server is unreachable', async () => {
    resetPassword.mockRejectedValue(new Error('network'));
    renderAt('/reset-password?token=tok123');

    await userEvent.type(screen.getByLabelText(/^new password/i), 'brand-new-pass');
    await userEvent.type(screen.getByLabelText(/^confirm new password/i), 'brand-new-pass');
    await userEvent.click(screen.getByRole('button', { name: /set new password/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/could not reach the server/i);
  });
});
