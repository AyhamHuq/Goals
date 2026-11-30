import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import type { User } from '../types';

const userContext = vi.fn();
const signOut = vi.fn();

vi.mock('../context/UserContext', () => ({ useUserContext: () => userContext() }));
vi.mock('../hooks/useSignOut', () => ({ useSignOut: () => signOut }));
vi.mock('../components/auth/AuthScreen', () => ({
  default: () => <div>sign-in screen</div>,
}));
vi.mock('../components/auth/ClaimPage', () => ({
  default: () => <div>claim page</div>,
}));
vi.mock('../components/Layout', async () => {
  const { Outlet } = await import('react-router-dom');
  return { default: () => <Outlet /> };
});
vi.mock('../components/dashboard/PersonalDashboard', () => ({
  default: () => <div>personal dashboard</div>,
}));
vi.mock('../components/dashboard/GroupDashboard', () => ({
  default: () => <div>group dashboard</div>,
}));
vi.mock('../components/history/HistoryView', () => ({
  default: () => <div>history view</div>,
}));

import App from '../App';

const member = { id: 'u1', display_name: 'Alice', group_id: 'g1' } as User;
const authUser = { id: 'a1', email: 'alice@example.com', name: 'Alice' };
const refreshMe = vi.fn();

const base = {
  selectedUser: null,
  users: [],
  usersLoading: false,
  authUser: null,
  authLoading: false,
  refreshMe,
};

const states = {
  loading: { ...base, authLoading: true, usersLoading: true },
  signedOut: base,
  noProfile: { ...base, authUser },
  member: { ...base, authUser, selectedUser: member, users: [member] },
};

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  userContext.mockReset();
  signOut.mockReset();
});

describe('App routing by auth state', () => {
  it('shows a loader while /api/me is loading', () => {
    userContext.mockReturnValue(states.loading);
    renderAt('/');
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    expect(screen.queryByText('sign-in screen')).not.toBeInTheDocument();
  });

  describe('signed out', () => {
    beforeEach(() => userContext.mockReturnValue(states.signedOut));

    it('shows the sign-in screen at /', () => {
      renderAt('/');
      expect(screen.getByText('sign-in screen')).toBeInTheDocument();
    });

    it.each(['/dashboard', '/group', '/history', '/nowhere'])(
      'sends %s back to sign-in',
      (path) => {
        renderAt(path);
        expect(screen.getByText('sign-in screen')).toBeInTheDocument();
        expect(screen.queryByText('personal dashboard')).not.toBeInTheDocument();
      },
    );

    it('still serves /claim/:token', async () => {
      renderAt('/claim/abc');
      expect(await screen.findByText('claim page')).toBeInTheDocument();
    });
  });

  describe('signed in without a profile', () => {
    beforeEach(() => userContext.mockReturnValue(states.noProfile));

    it('explains the account is not linked yet and offers sign out', async () => {
      renderAt('/');
      expect(screen.getByText(/isn.t linked to a group yet/i)).toBeInTheDocument();
      expect(screen.getByText(/open the claim link you were sent, or ask your group admin/i)).toBeInTheDocument();
      expect(screen.getByText(/alice@example.com/)).toBeInTheDocument();
      screen.getByRole('button', { name: 'Sign out' }).click();
      expect(signOut).toHaveBeenCalledTimes(1);
    });

    it('keeps the app pages out of reach', () => {
      renderAt('/dashboard');
      expect(screen.getByText(/isn.t linked to a group yet/i)).toBeInTheDocument();
      expect(screen.queryByText('personal dashboard')).not.toBeInTheDocument();
    });

    it('still serves /claim/:token', async () => {
      renderAt('/claim/abc');
      expect(await screen.findByText('claim page')).toBeInTheDocument();
    });
  });

  describe('signed in with a profile', () => {
    beforeEach(() => userContext.mockReturnValue(states.member));

    it('sends / to the dashboard', () => {
      renderAt('/');
      expect(screen.getByText('personal dashboard')).toBeInTheDocument();
    });

    it('serves the app pages', () => {
      renderAt('/group');
      expect(screen.getByText('group dashboard')).toBeInTheDocument();
    });

    it('still serves /claim/:token', async () => {
      renderAt('/claim/abc');
      expect(await screen.findByText('claim page')).toBeInTheDocument();
    });
  });
});
