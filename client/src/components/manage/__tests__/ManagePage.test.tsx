import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import type { GroupDetail, JoinRequests } from '../../../api/groups';

const h = vi.hoisted(() => ({ desktop: false }));
const selectedUser = vi.fn();
const getCurrentGroup = vi.fn();
const getJoinRequests = vi.fn();
const approveJoinRequest = vi.fn();
const rejectJoinRequest = vi.fn();
const regenerateInviteCode = vi.fn();
const setMemberRole = vi.fn();
const showToast = vi.fn();
const getGoalTypeRequests = vi.fn();
const getCategories = vi.fn();
const getManageMembers = vi.fn();
const getManageSummary = vi.fn();
const getInsights = vi.fn();
const createClaimLink = vi.fn();

vi.mock('../../../context/UserContext', () => ({
  useUserContext: () => ({ selectedUser: selectedUser() }),
}));
vi.mock('../../Toast', () => ({ useToast: () => ({ showToast }) }));
vi.mock('../../shell/shell', () => ({ useIsDesktop: () => h.desktop, useShell: () => ({}) }));
vi.mock('../../../api/categories', () => ({
  getGoalTypeRequests: () => getGoalTypeRequests(),
  getCategories: () => getCategories(),
}));
vi.mock('../../../api/groups', () => ({
  getCurrentGroup: () => getCurrentGroup(),
  getJoinRequests: () => getJoinRequests(),
  approveJoinRequest: (...args: unknown[]) => approveJoinRequest(...args),
  rejectJoinRequest: (...args: unknown[]) => rejectJoinRequest(...args),
  regenerateInviteCode: () => regenerateInviteCode(),
  setMemberRole: (...args: unknown[]) => setMemberRole(...args),
}));
vi.mock('../../../api/manage', () => ({
  getManageMembers: () => getManageMembers(),
  getManageSummary: () => getManageSummary(),
  getInsights: (...args: unknown[]) => getInsights(...args),
  createClaimLink: (...args: unknown[]) => createClaimLink(...args),
}));

import ManagePage from '../ManagePage';

const ME = { id: 'u1', display_name: 'Sam', role: 'admin' };
const groupMembers = [
  { id: 'u1', display_name: 'Sam', avatar_color: '#1976d2', role: 'admin', claimed: true },
  { id: 'u2', display_name: 'Alex', avatar_color: '#388e3c', role: 'member', claimed: true },
  { id: 'u3', display_name: 'Old Riley', avatar_color: '#d32f2f', role: 'member', claimed: false },
] as const;
const manageMembers = {
  inactive_after_days: 3,
  members: [
    { ...groupMembers[0], sign_in: ['email'], reminders_on: true, reminder_hour: 20, devices: 1, last_logged_on: '2026-12-01', days_since_log: 0, inactive: false, nudged_today: false },
    { ...groupMembers[1], sign_in: ['google'], reminders_on: true, reminder_hour: 20, devices: 1, last_logged_on: '2026-12-01', days_since_log: 0, inactive: false, nudged_today: false },
    { ...groupMembers[2], sign_in: [], reminders_on: false, reminder_hour: 20, devices: 0, last_logged_on: null, days_since_log: 9, inactive: true, nudged_today: false },
  ],
};

const adminGroup: GroupDetail = { id: 'g1', name: 'The Smiths', members: [...groupMembers], closeout_reminder_enabled: false, invite_code: 'ABCD2345' };
const memberGroup: GroupDetail = { id: 'g1', name: 'The Smiths', members: [...groupMembers], closeout_reminder_enabled: false };
const requests: JoinRequests = {
  requests: [{ id: 'r1', display_name: 'Jordan', email: 'jordan@example.com', created_at: '2026-01-01T00:00:00Z' }],
  unclaimed_profiles: [{ id: 'u3', display_name: 'Old Riley', avatar_color: '#d32f2f' }],
};
const insights = {
  today: '2026-12-01',
  range: { key: 'month', label: 'December', from: '2026-12-01', to: '2026-12-01', prev: null },
  kpis: {
    active: { count: 2, total: 3, most_inactive: null },
    avg_progress: { pct: 68, prev_pct: null, delta: null, compare_label: null },
    entries: { count: 14, prev: null, change_pct: null },
    closed_out: { pct: 50, days: 2, possible: 4, prev_pct: null },
    cheers: { count: 3, prev: null, change_pct: null },
  },
  series: { granularity: 'day', points: [{ date: '2026-12-01', entries: 14, closed_out: 2 }] },
  when: { cells: [[0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0]], busiest: [] },
  reminder_hour: 20,
  members: [],
};

function Where() {
  return <div data-testid="where">{useLocation().pathname + useLocation().search}</div>;
}

function renderAt(path = '/members') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/members" element={<ManagePage />} />
          <Route path="/members/:section" element={<ManagePage />} />
          <Route path="/dashboard" element={<div>today page</div>} />
        </Routes>
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function asAdmin() {
  selectedUser.mockReturnValue(ME);
  getCurrentGroup.mockResolvedValue(adminGroup);
  getJoinRequests.mockResolvedValue(requests);
  getGoalTypeRequests.mockResolvedValue({ types: [], units: [] });
  getCategories.mockResolvedValue([]);
  getManageMembers.mockResolvedValue(manageMembers);
  getManageSummary.mockResolvedValue({ challenge: null });
  getInsights.mockResolvedValue(insights);
}

beforeEach(() => {
  [
    selectedUser, getCurrentGroup, getJoinRequests, approveJoinRequest, rejectJoinRequest, regenerateInviteCode,
    setMemberRole, showToast, getGoalTypeRequests, getCategories, getManageMembers, getManageSummary, getInsights, createClaimLink,
  ].forEach((m) => m.mockReset());
  h.desktop = false;
  approveJoinRequest.mockResolvedValue(undefined);
  rejectJoinRequest.mockResolvedValue(undefined);
  setMemberRole.mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn().mockResolvedValue(undefined) }, configurable: true });
  Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
});

describe('as a plain member', () => {
  beforeEach(() => {
    selectedUser.mockReturnValue({ id: 'u2', display_name: 'Alex', role: 'member' });
    getCurrentGroup.mockResolvedValue(memberGroup);
  });

  it('lists the members with role and whether they have signed in', async () => {
    renderAt();
    expect(await screen.findByText('The Smiths')).toBeInTheDocument();
    expect(screen.getByText('Sam')).toBeInTheDocument();
    expect(screen.getByText('(you)')).toBeInTheDocument();
    expect(screen.getByText('Admin')).toBeInTheDocument(); // only Sam
    expect(screen.getByText(/hasn.t signed in yet/i)).toBeInTheDocument(); // Old Riley
  });

  it('shows no admin controls and never asks for admin data', async () => {
    renderAt();
    await screen.findByText('The Smiths');
    expect(screen.queryByText('Invite link')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /make admin|remove admin/i })).not.toBeInTheDocument();
    expect(getJoinRequests).not.toHaveBeenCalled();
    expect(getGoalTypeRequests).not.toHaveBeenCalled();
    expect(getManageSummary).not.toHaveBeenCalled();
    expect(getManageMembers).not.toHaveBeenCalled();
  });

  it.each(['/members/insights', '/members/people', '/members/challenges'])('sends %s back to the plain list', async (path) => {
    renderAt(path);
    await screen.findByText('The Smiths');
    expect(screen.getByTestId('where')).toHaveTextContent('/members');
    expect(screen.getByTestId('where').textContent).toBe('/members');
    expect(getManageMembers).not.toHaveBeenCalled();
  });
});

describe('the phone hub', () => {
  beforeEach(() => {
    asAdmin();
    getManageSummary.mockResolvedValue({ challenge: { id: 'c1', status: 'judging', needs_you: true, reason: 'judging' } });
    getGoalTypeRequests.mockResolvedValue({ types: [{ id: 't1' }], units: [{ id: 'x1' }] });
  });

  it('shows what needs the admin, then every section', async () => {
    renderAt();
    expect(await screen.findByRole('heading', { name: 'The Smiths' })).toBeInTheDocument();
    // 1 join request + 2 goal type/unit proposals + 1 challenge
    expect(await screen.findByText('Needs you · 4')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Challenge needs you/ })).toHaveAttribute('href', '/members/challenges');
    const nav = screen.getByRole('navigation', { name: 'Admin sections' });
    const names = within(nav).getAllByRole('link').map((a) => a.getAttribute('href'));
    expect(names).toEqual([
      '/members/insights',
      '/members/challenges',
      '/members/people',
      '/members/types',
      '/members/seasons',
      '/members/reminders',
      '/members/export',
    ]);
  });

  it('shows the month at a glance and links to insights', async () => {
    renderAt();
    expect(await screen.findByRole('link', { name: /at a glance. Open insights/i })).toHaveAttribute('href', '/members/insights');
    expect(await screen.findByText('2 of 3')).toBeInTheDocument();
    expect(screen.getByText('14')).toBeInTheDocument();
  });

  it('opens a section on its own page with a way back', async () => {
    renderAt('/members/people');
    expect(await screen.findByRole('heading', { name: 'Members' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Back to Manage group' }));
    expect(await screen.findByRole('navigation', { name: 'Admin sections' })).toBeInTheDocument();
    expect(screen.getByTestId('where').textContent).toBe('/members');
  });

  it('goes back to Today from the hub', async () => {
    renderAt();
    await userEvent.click(await screen.findByRole('button', { name: 'Back to Today' }));
    expect(await screen.findByText('today page')).toBeInTheDocument();
  });

  it('sends an unknown section back to the hub', async () => {
    renderAt('/members/nonsense');
    expect(await screen.findByRole('navigation', { name: 'Admin sections' })).toBeInTheDocument();
  });

  it('keeps the old ?tab=types link working', async () => {
    renderAt('/members?tab=types');
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/members/types'));
  });
});

describe('on desktop', () => {
  beforeEach(() => {
    h.desktop = true;
    asAdmin();
    getGoalTypeRequests.mockResolvedValue({ types: [{ id: 't1', name: 'Swimming', icon: 'wave', goal_type: 'accumulation', units: [{ id: 'un1', name: 'laps', to_base: 1, is_main: true, sort_order: 0 }], proposed_by: { id: 'u2', display_name: 'Alex' }, created_at: '2026-11-30T10:00:00Z', waiting_goals: [], similar: [] }], units: [] });
  });

  it('opens on Insights with one tab per section', async () => {
    renderAt();
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/members/insights'));
    const tabs = await screen.findByRole('navigation', { name: 'Manage group sections' });
    // Members and Goal types each carry a "1" chip (one join request, one proposed type)
    expect(within(tabs).getAllByRole('link').map((a) => a.textContent)).toEqual([
      'Insights', 'Members1', 'Goal types1', 'Seasons', 'Challenges', 'Reminders', 'Export',
    ]);
    expect(await screen.findByRole('heading', { name: 'The Smiths' })).toBeInTheDocument();
  });

  it('puts the waiting count on the tab', async () => {
    renderAt('/members/people');
    const tabs = await screen.findByRole('navigation', { name: 'Manage group sections' });
    expect(await within(tabs).findAllByLabelText('1 waiting')).toHaveLength(2); // Members and Goal types
  });

  it('keeps the old ?tab=types link working', async () => {
    renderAt('/members?tab=types');
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/members/types'));
    expect((await screen.findAllByText(/Swimming/)).length).toBeGreaterThan(0);
  });
});

describe('Members section', () => {
  beforeEach(asAdmin);

  it('shows the invite link and copies it', async () => {
    renderAt('/members/people');
    const link = await screen.findByTestId('invite-link');
    expect(link).toHaveTextContent(`${window.location.origin}/join/ABCD2345`);
    await userEvent.click(screen.getByRole('button', { name: 'Copy' }));
    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith(`${window.location.origin}/join/ABCD2345`));
    expect(showToast).toHaveBeenCalledWith(expect.objectContaining({ message: 'Invite link copied' }));
  });

  it('regenerates the invite code only after confirming', async () => {
    regenerateInviteCode.mockResolvedValue('NEWCODE9');
    renderAt('/members/people');
    await userEvent.click(await screen.findByRole('button', { name: 'New link' }));
    expect(regenerateInviteCode).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Create new link' }));
    await waitFor(() => expect(regenerateInviteCode).toHaveBeenCalledTimes(1));
  });

  it('lists pending requests and says so when nobody is waiting', async () => {
    renderAt('/members/people');
    expect(await screen.findByText('jordan@example.com')).toBeInTheDocument();
  });

  it('says so when nobody is waiting', async () => {
    getJoinRequests.mockResolvedValue({ ...requests, requests: [] });
    renderAt('/members/people');
    expect(await screen.findByText('No one is waiting to join.')).toBeInTheDocument();
  });

  it('approves a request as a new member, or links it to an unclaimed profile', async () => {
    renderAt('/members/people');
    await userEvent.click(await screen.findByRole('button', { name: 'Approve as new member' }));
    await waitFor(() => expect(approveJoinRequest).toHaveBeenCalledWith('r1', undefined));

    await userEvent.click(await screen.findByRole('button', { name: /approve & link to existing profile/i }));
    const dialog = await screen.findByRole('dialog');
    const confirm = within(dialog).getByRole('button', { name: 'Link and approve' });
    expect(confirm).toBeDisabled();
    await userEvent.click(within(dialog).getByRole('combobox'));
    await userEvent.click(await screen.findByRole('option', { name: 'Old Riley' }));
    await userEvent.click(confirm);
    await waitFor(() => expect(approveJoinRequest).toHaveBeenCalledWith('r1', 'u3'));
  });

  it('rejects a request, and shows the server message when approving fails', async () => {
    renderAt('/members/people');
    await userEvent.click(await screen.findByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(rejectJoinRequest).toHaveBeenCalledWith('r1'));

    approveJoinRequest.mockRejectedValue(
      Object.assign(new Error('409'), { isAxiosError: true, response: { status: 409, data: { error: 'This request was already decided or withdrawn' } } }),
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Approve as new member' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/already decided or withdrawn/i);
  });

  it('shows how each member signs in', async () => {
    renderAt('/members/people');
    expect(await screen.findByText('Email')).toBeInTheDocument();
    expect(screen.getByText('Google')).toBeInTheDocument();
    expect(screen.getByText('Not claimed yet')).toBeInTheDocument();
  });

  it('promotes, and refuses client-side to demote the last admin', async () => {
    renderAt('/members/people');
    expect(await screen.findByRole('button', { name: 'Remove admin from Sam' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Make admin Alex' }));
    await waitFor(() => expect(setMemberRole).toHaveBeenCalledWith('u2', 'admin'));
  });

  it('demotes an admin while another admin remains', async () => {
    getManageMembers.mockResolvedValue({
      ...manageMembers,
      members: manageMembers.members.map((m) => (m.id === 'u2' ? { ...m, role: 'admin' } : m)),
    });
    renderAt('/members/people');
    await userEvent.click(await screen.findByRole('button', { name: 'Remove admin from Alex' }));
    await waitFor(() => expect(setMemberRole).toHaveBeenCalledWith('u2', 'member'));
  });

  it('shows the server message when a role change is refused', async () => {
    setMemberRole.mockRejectedValue(
      Object.assign(new Error('409'), { isAxiosError: true, response: { status: 409, data: { error: 'A group needs at least one admin' } } }),
    );
    renderAt('/members/people');
    await userEvent.click(await screen.findByRole('button', { name: 'Make admin Alex' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/needs at least one admin/i);
  });

  it('copies a claim link, only for profiles nobody has claimed', async () => {
    createClaimLink.mockResolvedValue({ url: 'https://goals.example.com/claim/tok', expires_at: '2026-12-15T00:00:00Z' });
    renderAt('/members/people');
    const button = await screen.findByRole('button', { name: 'Send claim link to Old Riley' });
    expect(screen.queryByRole('button', { name: 'Send claim link to Alex' })).not.toBeInTheDocument();

    await userEvent.click(button);
    await waitFor(() => expect(createClaimLink).toHaveBeenCalledWith('u3'));
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('https://goals.example.com/claim/tok');
    expect(showToast).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('Old Riley') }));
  });

  it('shows an error when the group cannot be loaded', async () => {
    getCurrentGroup.mockRejectedValue(new Error('boom'));
    renderAt('/members/people');
    expect(await screen.findByText(/could not load your group/i)).toBeInTheDocument();
  });
});
