import React from 'react';
import { render, screen } from '@testing-library/react';
import { vi, describe, it, expect, beforeEach } from 'vitest';

const useAdminGroups = vi.fn();
const useCurrentChallenge = vi.fn();
const useChallengeHistory = vi.fn();
const apiGet = vi.fn();

const idleMutation = { mutate: vi.fn(), isPending: false };

vi.mock('../../../hooks/useAdmin', () => ({
  useAdminGroups: () => useAdminGroups(),
  useCurrentChallenge: (groupId?: string) => useCurrentChallenge(groupId),
  useChallengeHistory: (groupId?: string) => useChallengeHistory(groupId),
  useChallengeActivity: () => ({ data: undefined, isLoading: false }),
  useAdminUsers: () => ({ data: [] }),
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

beforeEach(() => {
  useAdminGroups.mockReset();
  useCurrentChallenge.mockReset();
  useChallengeHistory.mockReset();
  apiGet.mockReset();
  useCurrentChallenge.mockReturnValue({ data: null, isLoading: false });
  useChallengeHistory.mockReturnValue({ data: [] });
});

describe('AdminChallenges group selection', () => {
  it('waits for the group list', () => {
    useAdminGroups.mockReturnValue({ data: undefined });
    render(<AdminChallenges />);
    expect(screen.getByText('Loading...')).toBeInTheDocument();
  });

  it('manages the first group from GET /api/admin/groups', () => {
    useAdminGroups.mockReturnValue({
      data: [
        { id: 'group-1', name: 'Our Family', member_count: 6 },
        { id: 'group-2', name: 'Book Club', member_count: 3 },
      ],
    });
    render(<AdminChallenges />);

    expect(screen.getByText(/start a new challenge/i)).toBeInTheDocument();
    expect(useCurrentChallenge).toHaveBeenLastCalledWith('group-1');
    expect(useChallengeHistory).toHaveBeenLastCalledWith('group-1');
    expect(apiGet).not.toHaveBeenCalled();
  });
});
