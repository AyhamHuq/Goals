import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import type { User } from '../../../types';

const useSession = vi.fn();
const claimProfile = vi.fn();
const refreshMe = vi.fn();

vi.mock('../../../lib/authClient', () => ({
  authClient: {
    useSession: () => useSession(),
    signIn: { email: vi.fn(), social: vi.fn() },
    signUp: { email: vi.fn() },
  },
}));
vi.mock('../../../api/auth', () => ({
  claimProfile: (token: string) => claimProfile(token),
  getAuthConfig: () => Promise.resolve({ google: false }),
}));
vi.mock('../../../context/UserContext', () => ({
  useUserContext: () => ({ refreshMe }),
}));

import ClaimPage from '../ClaimPage';

const member = { id: 'u1', display_name: 'Alice' } as User;

function renderAt(path = '/claim/tok123') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/claim/:token" element={<ClaimPage />} />
        <Route path="/dashboard" element={<div>dashboard page</div>} />
        <Route path="/" element={<div>start page</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

function httpError(status: number) {
  return Object.assign(new Error(`HTTP ${status}`), { isAxiosError: true, response: { status } });
}

beforeEach(() => {
  useSession.mockReset();
  claimProfile.mockReset();
  refreshMe.mockReset();
  refreshMe.mockResolvedValue(undefined);
});

describe('ClaimPage', () => {
  it('shows a loader while the session is loading and does not claim yet', () => {
    useSession.mockReturnValue({ data: null, isPending: true });
    renderAt();
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    expect(claimProfile).not.toHaveBeenCalled();
  });

  it('shows the sign-in form when signed out and does not claim', async () => {
    useSession.mockReturnValue({ data: null, isPending: false });
    renderAt();
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByText(/claim your profile/i)).toBeInTheDocument();
    expect(claimProfile).not.toHaveBeenCalled();
  });

  it('claims the profile once signed in, re-reads /api/me and goes to the dashboard', async () => {
    useSession.mockReturnValue({ data: { user: { id: 'a1' } }, isPending: false });
    claimProfile.mockResolvedValue(member);
    renderAt();
    expect(await screen.findByText('dashboard page')).toBeInTheDocument();
    expect(claimProfile).toHaveBeenCalledTimes(1);
    expect(claimProfile).toHaveBeenCalledWith('tok123');
    expect(refreshMe).toHaveBeenCalledTimes(1);
  });

  it.each([
    [404, /isn.t valid/i],
    [410, /expired or was already used/i],
    [409, /already linked to a different profile/i],
  ])('shows a friendly message for HTTP %i', async (status, message) => {
    useSession.mockReturnValue({ data: { user: { id: 'a1' } }, isPending: false });
    claimProfile.mockRejectedValue(httpError(status));
    renderAt();
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(refreshMe).not.toHaveBeenCalled();
    expect(screen.queryByText('dashboard page')).not.toBeInTheDocument();
  });

  it('shows a generic message for unexpected failures', async () => {
    useSession.mockReturnValue({ data: { user: { id: 'a1' } }, isPending: false });
    claimProfile.mockRejectedValue(new Error('network'));
    renderAt();
    expect(await screen.findByText(/something went wrong/i)).toBeInTheDocument();
  });

  it('offers a way back to the start after an error', async () => {
    useSession.mockReturnValue({ data: { user: { id: 'a1' } }, isPending: false });
    claimProfile.mockRejectedValue(httpError(410));
    renderAt();
    const back = await screen.findByRole('button', { name: /back to the start/i });
    await userEvent.click(back);
    await waitFor(() => expect(screen.getByText('start page')).toBeInTheDocument());
  });
});
