import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import type { User } from '../../../types';

const signOut = vi.fn();
let currentUser: Partial<User> = { id: 'u1', display_name: 'Alice', avatar_color: '#2F6B5A', role: 'member' };
const NONE = { members: 0, goalTypes: 0, challenge: 0, total: 0 };
let counts = NONE;
const useManageCounts = vi.fn((enabled: boolean) => (enabled ? counts : NONE));

vi.mock('../../../hooks/useSignOut', () => ({ useSignOut: () => signOut }));
vi.mock('../../../context/UserContext', () => ({
  useUserContext: () => ({ selectedUser: currentUser as User }),
}));
vi.mock('../../../hooks/useManage', () => ({ useManageCounts: (enabled: boolean) => useManageCounts(enabled) }));
vi.mock('../../../hooks/useGroups', () => ({
  useCurrentGroup: () => ({ data: { id: 'g1', name: 'The Huqs', members: [] } }),
}));

import ProfileSheet from '../ProfileSheet';
import SideNav from '../SideNav';

beforeEach(() => {
  signOut.mockReset();
  useManageCounts.mockClear();
  currentUser = { id: 'u1', display_name: 'Alice', avatar_color: '#2F6B5A', role: 'member', push_reminders_enabled: true, reminder_hour: 20 };
  counts = NONE;
});

function renderSheet(onOpenNotifications = vi.fn()) {
  return render(
    <MemoryRouter initialEntries={['/dashboard']}>
      <ProfileSheet open onClose={vi.fn()} onOpenNotifications={onOpenNotifications} />
      <Routes>
        <Route path="/members" element={<div>members page</div>} />
        <Route path="*" element={null} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('ProfileSheet', () => {
  it('signs out when Sign out is chosen', async () => {
    renderSheet();
    await userEvent.click(screen.getByText('Sign out'));
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it('gives a plain member a Members row, and no Manage group card', async () => {
    renderSheet();
    expect(screen.queryByText('Manage group')).not.toBeInTheDocument();
    expect(useManageCounts).toHaveBeenCalledWith(false);
    await userEvent.click(screen.getByText('Members'));
    expect(await screen.findByText('members page')).toBeInTheDocument();
  });

  it('gives admins a Manage group card with what is waiting', async () => {
    currentUser = { ...currentUser, role: 'admin' };
    counts = { members: 2, goalTypes: 1, challenge: 1, total: 4 };
    renderSheet();
    expect(screen.getByText('Admin of The Huqs')).toBeInTheDocument();
    expect(screen.getByLabelText('4 pending')).toBeInTheDocument();
    expect(screen.queryByText('Members')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Manage group/ }));
    expect(await screen.findByText('members page')).toBeInTheDocument();
  });

  it('shows no badge when nothing is waiting', () => {
    currentUser = { ...currentUser, role: 'admin' };
    renderSheet();
    expect(screen.getByText('Manage group')).toBeInTheDocument();
    expect(screen.queryByLabelText(/pending/)).not.toBeInTheDocument();
  });

  it('opens my reminders and shows the time', async () => {
    const onOpenNotifications = vi.fn();
    renderSheet(onOpenNotifications);
    expect(screen.getByText('8 PM')).toBeInTheDocument();
    await userEvent.click(screen.getByText('My notifications'));
    expect(onOpenNotifications).toHaveBeenCalledTimes(1);
  });

  it('says Off when reminders are off', () => {
    currentUser = { ...currentUser, push_reminders_enabled: false };
    renderSheet();
    expect(screen.getByText('Off')).toBeInTheDocument();
  });

  it('does not offer a theme switch any more', () => {
    renderSheet();
    expect(screen.queryByText('Dark')).not.toBeInTheDocument();
  });
});

describe('SideNav', () => {
  function renderNav(path = '/dashboard') {
    return render(
      <MemoryRouter initialEntries={[path]}>
        <SideNav onOpenNotifications={vi.fn()} />
      </MemoryRouter>,
    );
  }

  it('links to the three main screens and marks the current one', () => {
    renderNav('/group');
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(nav).toHaveTextContent('Today');
    expect(screen.getByRole('link', { name: 'Family' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'History' })).toHaveAttribute('href', '/history');
  });

  it('shows the group name for members and does not ask for admin counts', () => {
    renderNav();
    expect(screen.getByText('The Huqs')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Members' })).toBeInTheDocument();
    expect(useManageCounts).toHaveBeenCalledWith(false);
  });

  it('gives admins "Manage group" with everything that is waiting on them', () => {
    currentUser = { ...currentUser, role: 'admin' };
    counts = { members: 1, goalTypes: 3, challenge: 1, total: 5 };
    renderNav();
    expect(screen.getByRole('link', { name: /Manage group/ })).toBeInTheDocument();
    expect(screen.getByLabelText('5 pending')).toBeInTheDocument();
    expect(useManageCounts).toHaveBeenCalledWith(true);
  });

  it('shows members no badge', () => {
    counts = { members: 0, goalTypes: 1, challenge: 0, total: 1 };
    renderNav();
    expect(screen.queryByLabelText(/pending/)).not.toBeInTheDocument();
  });

  it('opens my reminders', async () => {
    const open = vi.fn();
    render(
      <MemoryRouter>
        <SideNav onOpenNotifications={open} />
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'My notifications' }));
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('signs out from the footer', async () => {
    renderNav();
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(signOut).toHaveBeenCalledTimes(1);
  });
});
