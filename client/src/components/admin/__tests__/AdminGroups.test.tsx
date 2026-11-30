import React from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { vi, describe, it, expect, beforeEach } from 'vitest';

const useAdminGroups = vi.fn();
vi.mock('../../../hooks/useAdmin', () => ({ useAdminGroups: () => useAdminGroups() }));
vi.mock('@mui/icons-material', () => {
  const Icon = () => null;
  return { Groups: Icon };
});

import AdminGroups from '../AdminGroups';

const FAMILY = '11111111-1111-4111-8111-111111111111';
const CLUB = '22222222-2222-4222-8222-222222222222';
const GROUPS = [
  { id: FAMILY, name: 'Our Family', member_count: 6, claimed_count: 4, pending_requests: 2, created_at: '2026-01-01T00:00:00Z', last_active_at: '2026-04-10T12:00:00Z' },
  { id: CLUB, name: 'Book Club', member_count: 3, claimed_count: 0, pending_requests: 1, created_at: '2026-02-01T00:00:00Z', last_active_at: null },
];

function Where() {
  const loc = useLocation();
  return <div data-testid="where">{loc.pathname + loc.search}</div>;
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/groups']}>
      <Routes>
        <Route path="/groups" element={<AdminGroups />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  useAdminGroups.mockReset();
});

describe('AdminGroups', () => {
  it('shows a loading state', () => {
    useAdminGroups.mockReturnValue({ data: undefined, isLoading: true });
    renderPage();
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
  });

  it('lists every group with member and claimed counts', () => {
    useAdminGroups.mockReturnValue({ data: GROUPS, isLoading: false });
    renderPage();
    const family = screen.getByRole('row', { name: /Our Family/ });
    expect(within(family).getByText('6')).toBeInTheDocument();
    expect(within(family).getByText('4')).toBeInTheDocument();
    const club = screen.getByRole('row', { name: /Book Club/ });
    expect(within(club).getByText('3')).toBeInTheDocument();
    expect(within(club).getByText('0')).toBeInTheDocument();
    expect(within(club).getByText('Never')).toBeInTheDocument();
  });

  it('shows pending join requests per group', () => {
    useAdminGroups.mockReturnValue({ data: GROUPS, isLoading: false });
    renderPage();
    expect(screen.getByRole('columnheader', { name: 'Pending requests' })).toBeInTheDocument();
    expect(within(screen.getByRole('row', { name: /Our Family/ })).getByText('2')).toBeInTheDocument();
    expect(within(screen.getByRole('row', { name: /Book Club/ })).getByText('1')).toBeInTheDocument();
  });

  it('selects the group and opens Overview when a group is clicked', async () => {
    useAdminGroups.mockReturnValue({ data: GROUPS, isLoading: false });
    renderPage();
    await userEvent.click(screen.getByText('Book Club'));
    expect(screen.getByTestId('where')).toHaveTextContent(`/overview?group=${CLUB}`);
    expect(window.localStorage.getItem('admin.group')).toBe(CLUB);
  });

  it('shows an empty state with no groups', () => {
    useAdminGroups.mockReturnValue({ data: [], isLoading: false });
    renderPage();
    expect(screen.getByText(/no groups yet/i)).toBeInTheDocument();
  });
});
