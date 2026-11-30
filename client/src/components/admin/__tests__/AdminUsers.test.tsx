import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { vi, describe, it, expect, beforeEach } from 'vitest';

const useAdminUsers = vi.fn();
vi.mock('../../../hooks/useAdmin', () => ({
  useAdminUsers: (from: string, to: string, groupId?: string) => useAdminUsers(from, to, groupId),
}));
vi.mock('../../../api/admin', () => ({ createClaimLink: vi.fn() }));
vi.mock('@mui/icons-material', () => {
  const Icon = () => null;
  return { NotificationsActive: Icon, NotificationsOff: Icon, LocalFireDepartment: Icon };
});
vi.mock('../shared/TimeRangeFilter', () => ({
  default: () => null,
  daysAgo: () => '2026-03-01',
  today: () => '2026-04-01',
}));
vi.mock('../ClaimLinkButton', () => ({ default: () => null }));

import AdminUsers from '../AdminUsers';

const CLUB = '22222222-2222-4222-8222-222222222222';
const USER = {
  id: 'u1', display_name: 'Alice', avatar_color: '#123456', last_active_at: null,
  created_at: '2026-01-01', push_reminders_enabled: false, claimed: true,
  group_id: CLUB, group_name: 'Book Club', goals_count: 1, entries_count: 2,
  likes_given: 0, likes_received: 0, streak: 0, avg_completion: 50, period_count: 1,
};

function renderUsers(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AdminUsers />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  useAdminUsers.mockReset();
  useAdminUsers.mockReturnValue({ data: [USER], isLoading: false });
});

describe('AdminUsers group scoping', () => {
  it('shows a Group column when All groups is selected', () => {
    renderUsers('/users');
    expect(useAdminUsers).toHaveBeenLastCalledWith(expect.any(String), expect.any(String), undefined);
    expect(screen.getByRole('columnheader', { name: 'Group' })).toBeInTheDocument();
    expect(screen.getByText('Book Club')).toBeInTheDocument();
  });

  it('hides the Group column and scopes the query when a group is selected', () => {
    renderUsers(`/users?group=${CLUB}`);
    expect(useAdminUsers).toHaveBeenLastCalledWith(expect.any(String), expect.any(String), CLUB);
    expect(screen.queryByRole('columnheader', { name: 'Group' })).not.toBeInTheDocument();
    expect(screen.queryByText('Book Club')).not.toBeInTheDocument();
  });
});
