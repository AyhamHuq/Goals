import React from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { vi, describe, it, expect, beforeEach } from 'vitest';

const useAdminGroups = vi.fn();

vi.mock('../../../hooks/useAdmin', () => ({ useAdminGroups: () => useAdminGroups() }));
vi.mock('../../../api/admin', () => ({ adminLogout: vi.fn() }));
vi.mock('@mui/icons-material', () => {
  const Icon = () => null;
  return {
    Dashboard: Icon, People: Icon, BarChart: Icon, FileDownload: Icon, Menu: Icon,
    AdminPanelSettings: Icon, Logout: Icon, Notifications: Icon, CardGiftcard: Icon, Groups: Icon,
  };
});

import AdminLayout from '../AdminLayout';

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

function renderLayout(initial: string) {
  return render(
    <MemoryRouter initialEntries={[initial]}>
      <Routes>
        <Route element={<AdminLayout />}>
          <Route path="*" element={<Where />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

const where = () => screen.getByTestId('where').textContent;

async function chooseGroup(name: string) {
  await userEvent.click(screen.getByRole('combobox', { name: /group/i }));
  await userEvent.click(await screen.findByRole('option', { name }));
}

beforeEach(() => {
  window.localStorage.clear();
  useAdminGroups.mockReset();
  useAdminGroups.mockReturnValue({ data: GROUPS });
});

describe('AdminLayout group selector', () => {
  it('offers All groups plus every group', async () => {
    renderLayout('/overview');
    await userEvent.click(screen.getByRole('combobox', { name: /group/i }));
    const options = within(await screen.findByRole('listbox')).getAllByRole('option').map(o => o.textContent);
    expect(options).toEqual(['All groups', 'Our Family', 'Book Club']);
  });

  it('defaults to All groups with no query param', () => {
    renderLayout('/overview');
    expect(screen.getByRole('combobox', { name: /group/i })).toHaveTextContent('All groups');
  });

  it('reflects ?group= from the URL', () => {
    renderLayout(`/overview?group=${CLUB}`);
    expect(screen.getByRole('combobox', { name: /group/i })).toHaveTextContent('Book Club');
  });

  it('writes the choice to the URL and remembers it', async () => {
    renderLayout('/engagement');
    await chooseGroup('Book Club');
    expect(where()).toBe(`/engagement?group=${CLUB}`);
    expect(window.localStorage.getItem('admin.group')).toBe(CLUB);
  });

  it('choosing All groups clears the URL param and the remembered choice', async () => {
    renderLayout(`/overview?group=${CLUB}`);
    await chooseGroup('All groups');
    expect(where()).toBe('/overview');
    expect(window.localStorage.getItem('admin.group')).toBeNull();
  });

  it('restores the remembered group when the URL has none', () => {
    window.localStorage.setItem('admin.group', FAMILY);
    renderLayout('/users');
    expect(where()).toBe(`/users?group=${FAMILY}`);
    expect(screen.getByRole('combobox', { name: /group/i })).toHaveTextContent('Our Family');
  });

  it('lets the URL win over the remembered group', () => {
    window.localStorage.setItem('admin.group', FAMILY);
    renderLayout(`/users?group=${CLUB}`);
    expect(where()).toBe(`/users?group=${CLUB}`);
  });

  it('drops a remembered group that no longer exists', () => {
    window.localStorage.setItem('admin.group', '33333333-3333-4333-8333-333333333333');
    renderLayout('/users');
    expect(where()).toBe('/users');
  });

  it('keeps working when localStorage throws', async () => {
    const spy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    renderLayout('/overview');
    await chooseGroup('Our Family');
    expect(where()).toBe(`/overview?group=${FAMILY}`);
    spy.mockRestore();
    set.mockRestore();
  });

  it('keeps the selection when navigating from the sidebar', async () => {
    renderLayout(`/overview?group=${CLUB}`);
    await userEvent.click(screen.getByRole('button', { name: 'Users' }));
    expect(where()).toBe(`/users?group=${CLUB}`);
  });

  it('leaves a detail page for the list when the group changes, since the detail may not belong to it', async () => {
    renderLayout(`/users/abc?group=${FAMILY}`);
    await chooseGroup('Book Club');
    expect(where()).toBe(`/users?group=${CLUB}`);
  });

  it('links to the Groups page', async () => {
    renderLayout(`/overview?group=${CLUB}`);
    await userEvent.click(screen.getByRole('button', { name: 'Groups' }));
    expect(where().startsWith('/groups')).toBe(true);
  });
});
