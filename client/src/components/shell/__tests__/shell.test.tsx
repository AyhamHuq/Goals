import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import type { User } from '../../../types';

const signOut = vi.fn();
let currentUser: Partial<User> = { id: 'u1', display_name: 'Alice', avatar_color: '#2F6B5A', role: 'member' };
let pendingRequests: { id: string }[] = [];
let typeRequests: { types: unknown[]; units: unknown[] } = { types: [], units: [] };
const useJoinRequests = vi.fn((enabled: boolean) => ({ data: enabled ? { requests: pendingRequests, unclaimed_profiles: [] } : undefined }));

vi.mock('../../../hooks/useSignOut', () => ({ useSignOut: () => signOut }));
vi.mock('../../../context/UserContext', () => ({
  useUserContext: () => ({ selectedUser: currentUser as User }),
}));
vi.mock('../../../hooks/useCategories', () => ({
  useGoalTypeRequests: (enabled: boolean) => ({ data: enabled ? typeRequests : undefined }),
}));
vi.mock('../../../hooks/useGroups', () => ({
  useCurrentGroup: () => ({ data: { id: 'g1', name: 'The Huqs', members: [] } }),
  useJoinRequests: (enabled: boolean) => useJoinRequests(enabled),
}));

import ProfileSheet from '../ProfileSheet';
import SideNav from '../SideNav';

beforeEach(() => {
  signOut.mockReset();
  useJoinRequests.mockClear();
  currentUser = { id: 'u1', display_name: 'Alice', avatar_color: '#2F6B5A', role: 'member' };
  pendingRequests = [];
  typeRequests = { types: [], units: [] };
});

describe('ProfileSheet', () => {
  it('signs out when Sign out is chosen', async () => {
    render(
      <MemoryRouter>
        <ProfileSheet open onClose={vi.fn()} onOpenNotifications={vi.fn()} />
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByText('Sign out'));
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it('opens the members page', async () => {
    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <ProfileSheet open onClose={vi.fn()} onOpenNotifications={vi.fn()} />
        <Routes>
          <Route path="/members" element={<div>members page</div>} />
          <Route path="*" element={null} />
        </Routes>
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByText('Members'));
    expect(await screen.findByText('members page')).toBeInTheDocument();
  });

  it('opens reminder settings', async () => {
    const onOpenNotifications = vi.fn();
    render(
      <MemoryRouter>
        <ProfileSheet open onClose={vi.fn()} onOpenNotifications={onOpenNotifications} />
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByText('Reminders'));
    expect(onOpenNotifications).toHaveBeenCalledTimes(1);
  });

  it('does not offer a theme switch any more', () => {
    render(
      <MemoryRouter>
        <ProfileSheet open onClose={vi.fn()} onOpenNotifications={vi.fn()} />
      </MemoryRouter>,
    );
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

  it('shows the group name for members and does not ask for join requests', () => {
    renderNav();
    expect(screen.getByText('The Huqs')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Members' })).toBeInTheDocument();
    expect(useJoinRequests).toHaveBeenCalledWith(false);
  });

  it('gives admins "Manage group" with the pending request count', () => {
    currentUser = { ...currentUser, role: 'admin' };
    pendingRequests = [{ id: 'r1' }, { id: 'r2' }];
    renderNav();
    expect(screen.getByRole('link', { name: /Manage group/ })).toBeInTheDocument();
    expect(screen.getByLabelText('2 pending')).toBeInTheDocument();
  });

  it('counts goal type and unit requests with the join requests in the badge', () => {
    currentUser = { ...currentUser, role: 'admin' };
    pendingRequests = [{ id: 'r1' }];
    typeRequests = { types: [{ id: 't1' }], units: [{ id: 'u1' }, { id: 'u2' }] };
    renderNav();
    expect(screen.getByLabelText('4 pending')).toBeInTheDocument();
  });

  it('shows members no badge', () => {
    typeRequests = { types: [{ id: 't1' }], units: [] };
    renderNav();
    expect(screen.queryByLabelText(/pending/)).not.toBeInTheDocument();
  });

  it('signs out from the footer', async () => {
    renderNav();
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(signOut).toHaveBeenCalledTimes(1);
  });
});
