import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { vi, describe, it, expect, beforeEach } from 'vitest';

const useAdminGroups = vi.fn();
const useCurrentChallenge = vi.fn();
const useChallengeHistory = vi.fn();
const useAdminUsers = vi.fn();
const apiGet = vi.fn();

const idleMutation = { mutate: vi.fn(), isPending: false };

vi.mock('../../../hooks/useAdmin', () => ({
  useAdminGroups: () => useAdminGroups(),
  useCurrentChallenge: (groupId?: string) => useCurrentChallenge(groupId),
  useChallengeHistory: (groupId?: string) => useChallengeHistory(groupId),
  useChallengeActivity: () => ({ data: undefined, isLoading: false }),
  useAdminUsers: (from: string, to: string, groupId?: string) => useAdminUsers(from, to, groupId),
  useCreateChallenge: () => idleMutation,
  usePickWinner: () => idleMutation,
  useSetLeader: () => idleMutation,
  useCancelChallenge: () => idleMutation,
}));
// The icons barrel import is huge; stub just the icons this page uses
vi.mock('@mui/icons-material', () => {
  const Icon = () => null;
  return {
    EmojiEvents: Icon,
    CardGiftcard: Icon,
    Timer: Icon,
    Cancel: Icon,
    CheckCircle: Icon,
    History: Icon,
    PlayArrow: Icon,
    Star: Icon,
  };
});
// The admin host has no member session: the page must never call the session-scoped /users
vi.mock('../../../api/client', () => ({ default: { get: (...a: unknown[]) => apiGet(...a) } }));

import AdminChallenges from '../AdminChallenges';

const FAMILY = '11111111-1111-4111-8111-111111111111';
const CLUB = '22222222-2222-4222-8222-222222222222';
const GROUPS = [
  { id: FAMILY, name: 'Our Family', member_count: 6, claimed_count: 4, pending_requests: 0, created_at: '2026-01-01', last_active_at: null },
  { id: CLUB, name: 'Book Club', member_count: 3, claimed_count: 1, pending_requests: 0, created_at: '2026-02-01', last_active_at: null },
];

function Where() {
  const loc = useLocation();
  return <div data-testid="where">{loc.pathname + loc.search}</div>;
}

function renderPage(path = '/challenges') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AdminChallenges />
      <Where />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  useAdminGroups.mockReset();
  useCurrentChallenge.mockReset();
  useChallengeHistory.mockReset();
  useAdminUsers.mockReset();
  apiGet.mockReset();
  useCurrentChallenge.mockReturnValue({ data: null, isLoading: false });
  useChallengeHistory.mockReturnValue({ data: [] });
  useAdminUsers.mockReturnValue({ data: [] });
});

describe('AdminChallenges with All groups selected', () => {
  it('waits for the group list', () => {
    useAdminGroups.mockReturnValue({ data: undefined });
    renderPage();
    expect(screen.getByText('Loading...')).toBeInTheDocument();
  });

  it('asks for a group instead of guessing one', () => {
    useAdminGroups.mockReturnValue({ data: GROUPS });
    renderPage();

    expect(screen.getByText(/challenges are per group/i)).toBeInTheDocument();
    expect(screen.getByText('Our Family')).toBeInTheDocument();
    expect(screen.getByText('Book Club')).toBeInTheDocument();
    expect(screen.queryByText(/start a new challenge/i)).not.toBeInTheDocument();
    // no challenge data is fetched for an undefined group
    expect(useCurrentChallenge).toHaveBeenLastCalledWith(undefined);
    expect(useChallengeHistory).toHaveBeenLastCalledWith(undefined);
    expect(apiGet).not.toHaveBeenCalled();
  });

  it('selects the group from the picker', async () => {
    useAdminGroups.mockReturnValue({ data: GROUPS });
    renderPage();
    await userEvent.click(screen.getByText('Book Club'));
    expect(screen.getByTestId('where')).toHaveTextContent(`/challenges?group=${CLUB}`);
    expect(window.localStorage.getItem('admin.group')).toBe(CLUB);
  });
});

describe('AdminChallenges with a group selected', () => {
  it('manages the selected group, not the first one', () => {
    useAdminGroups.mockReturnValue({ data: GROUPS });
    renderPage(`/challenges?group=${CLUB}`);

    expect(screen.getByText(/start a new challenge/i)).toBeInTheDocument();
    expect(useCurrentChallenge).toHaveBeenLastCalledWith(CLUB);
    expect(useChallengeHistory).toHaveBeenLastCalledWith(CLUB);
    expect(useAdminUsers).toHaveBeenLastCalledWith(expect.any(String), expect.any(String), CLUB);
    expect(apiGet).not.toHaveBeenCalled();
  });

  it('does not need the group list to load when the URL already names the group', () => {
    useAdminGroups.mockReturnValue({ data: undefined });
    renderPage(`/challenges?group=${FAMILY}`);
    expect(screen.getByText(/start a new challenge/i)).toBeInTheDocument();
  });
});
