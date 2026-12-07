import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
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
vi.mock('../components/groups/JoinPage', () => ({
  default: () => <div>join page</div>,
}));
vi.mock('../components/groups/OnboardingScreen', () => ({
  default: ({ initialCode }: { initialCode?: string }) => (
    <div>onboarding screen{initialCode ? ` for ${initialCode}` : ''}</div>
  ),
}));
vi.mock('../components/groups/PendingApprovalScreen', () => ({
  default: () => <div>pending approval screen</div>,
}));
vi.mock('../components/manage/ManagePage', () => ({
  default: () => <div>members page</div>,
}));
vi.mock('../components/Layout', async () => {
  const { Outlet } = await import('react-router-dom');
  return { default: () => <Outlet /> };
});
vi.mock('../components/dashboard/PersonalDashboard', async () => {
  const { useLocation } = await import('react-router-dom');
  function PersonalDashboardStub() {
    return (
      <div>
        personal dashboard<span data-testid="search">{useLocation().search}</span>
      </div>
    );
  }
  return { default: PersonalDashboardStub };
});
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
  pendingRequest: null,
  authLoading: false,
  refreshMe,
};

const states = {
  loading: { ...base, authLoading: true, usersLoading: true },
  signedOut: base,
  noProfile: { ...base, authUser },
  pending: {
    ...base,
    authUser,
    pendingRequest: { id: 'r1', group_name: 'The Smiths', created_at: '2026-01-01T00:00:00Z' },
  },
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
  sessionStorage.clear();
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

    it('still serves /join/:code', async () => {
      renderAt('/join/ABCD2345');
      expect(await screen.findByText('join page')).toBeInTheDocument();
    });
  });

  describe('signed in without a profile', () => {
    beforeEach(() => userContext.mockReturnValue(states.noProfile));

    it('shows onboarding at /', () => {
      renderAt('/');
      expect(screen.getByText('onboarding screen')).toBeInTheDocument();
    });

    it('opens the join step with the code remembered from an invite link', () => {
      sessionStorage.setItem('pendingInviteCode', 'ABCD2345');
      renderAt('/');
      expect(screen.getByText('onboarding screen for ABCD2345')).toBeInTheDocument();
    });

    it.each(['/dashboard', '/members'])('keeps %s out of reach', (path) => {
      renderAt(path);
      expect(screen.getByText('onboarding screen')).toBeInTheDocument();
      expect(screen.queryByText('personal dashboard')).not.toBeInTheDocument();
      expect(screen.queryByText('members page')).not.toBeInTheDocument();
    });

    it('still serves /claim/:token and /join/:code', async () => {
      renderAt('/claim/abc');
      expect(await screen.findByText('claim page')).toBeInTheDocument();
      cleanup();
      renderAt('/join/ABCD2345');
      expect(await screen.findByText('join page')).toBeInTheDocument();
    });
  });

  describe('signed in with a join request pending', () => {
    beforeEach(() => userContext.mockReturnValue(states.pending));

    it('shows the waiting screen at /, not onboarding', () => {
      renderAt('/');
      expect(screen.getByText('pending approval screen')).toBeInTheDocument();
      expect(screen.queryByText(/onboarding screen/)).not.toBeInTheDocument();
    });

    it('keeps the app pages out of reach', () => {
      renderAt('/group');
      expect(screen.getByText('pending approval screen')).toBeInTheDocument();
      expect(screen.queryByText('group dashboard')).not.toBeInTheDocument();
    });

    it('still serves /claim/:token and /join/:code', async () => {
      renderAt('/claim/abc');
      expect(await screen.findByText('claim page')).toBeInTheDocument();
      cleanup();
      renderAt('/join/ABCD2345');
      expect(await screen.findByText('join page')).toBeInTheDocument();
    });
  });

  describe('signed in with a profile', () => {
    beforeEach(() => userContext.mockReturnValue(states.member));

    it('sends / to the dashboard', () => {
      renderAt('/');
      expect(screen.getByText('personal dashboard')).toBeInTheDocument();
    });

    it('keeps the query string when it sends / to the dashboard (notification deep links)', () => {
      renderAt('/?log=g1&amount=12');
      expect(screen.getByText('personal dashboard')).toBeInTheDocument();
      expect(screen.getByTestId('search')).toHaveTextContent('?log=g1&amount=12');
    });

    it('serves the app pages', () => {
      renderAt('/group');
      expect(screen.getByText('group dashboard')).toBeInTheDocument();
    });

    it('serves the members page', () => {
      renderAt('/members');
      expect(screen.getByText('members page')).toBeInTheDocument();
    });

    it('still serves /join/:code (it explains you are already in a group)', async () => {
      renderAt('/join/ABCD2345');
      expect(await screen.findByText('join page')).toBeInTheDocument();
    });

    it('still serves /claim/:token', async () => {
      renderAt('/claim/abc');
      expect(await screen.findByText('claim page')).toBeInTheDocument();
    });
  });
});
