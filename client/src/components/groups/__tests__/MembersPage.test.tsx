import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import type { GroupDetail, JoinRequests } from '../../../api/groups';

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

vi.mock('../../../context/UserContext', () => ({
  useUserContext: () => ({ selectedUser: selectedUser() }),
}));
vi.mock('../../Toast', () => ({ useToast: () => ({ showToast }) }));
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

import MembersPage from '../MembersPage';

const ME = { id: 'u1', display_name: 'Sam', role: 'admin' };
const members = [
  { id: 'u1', display_name: 'Sam', avatar_color: '#1976d2', role: 'admin', claimed: true },
  { id: 'u2', display_name: 'Alex', avatar_color: '#388e3c', role: 'member', claimed: true },
  { id: 'u3', display_name: 'Old Riley', avatar_color: '#d32f2f', role: 'member', claimed: false },
] as const;

const adminGroup: GroupDetail = { id: 'g1', name: 'The Smiths', members: [...members], invite_code: 'ABCD2345' };
const memberGroup: GroupDetail = { id: 'g1', name: 'The Smiths', members: [...members] };
const requests: JoinRequests = {
  requests: [
    { id: 'r1', display_name: 'Jordan', email: 'jordan@example.com', created_at: '2026-01-01T00:00:00Z' },
  ],
  unclaimed_profiles: [{ id: 'u3', display_name: 'Old Riley', avatar_color: '#d32f2f' }],
};

function renderPage(path = '/members') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <MembersPage />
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
}

beforeEach(() => {
  [
    selectedUser,
    getCurrentGroup,
    getJoinRequests,
    approveJoinRequest,
    rejectJoinRequest,
    regenerateInviteCode,
    setMemberRole,
    showToast,
    getGoalTypeRequests,
    getCategories,
  ].forEach((m) => m.mockReset());
  approveJoinRequest.mockResolvedValue(undefined);
  rejectJoinRequest.mockResolvedValue(undefined);
  setMemberRole.mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
    configurable: true,
  });
  Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
});

describe('MembersPage as a plain member', () => {
  beforeEach(() => {
    selectedUser.mockReturnValue({ id: 'u2', display_name: 'Alex', role: 'member' });
    getCurrentGroup.mockResolvedValue(memberGroup);
  });

  it('lists the members with role and whether they have signed in', async () => {
    renderPage();
    expect(await screen.findByText('The Smiths')).toBeInTheDocument();
    expect(screen.getByText('Sam')).toBeInTheDocument();
    expect(screen.getByText('Alex')).toBeInTheDocument();
    expect(screen.getByText('(you)')).toBeInTheDocument();
    expect(screen.getByText('Admin')).toBeInTheDocument(); // only Sam
    expect(screen.getByText(/hasn.t signed in yet/i)).toBeInTheDocument(); // Old Riley
  });

  it('shows no admin controls and never asks for the requests', async () => {
    renderPage();
    await screen.findByText('The Smiths');
    expect(screen.queryByText('Invite link')).not.toBeInTheDocument();
    expect(screen.queryByText('Join requests')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /make admin|remove admin/i })).not.toBeInTheDocument();
    expect(getJoinRequests).not.toHaveBeenCalled();
    expect(getGoalTypeRequests).not.toHaveBeenCalled();
    expect(screen.queryByRole('tab', { name: /Goal types/ })).not.toBeInTheDocument();
  });
});

describe('MembersPage as an admin', () => {
  beforeEach(asAdmin);

  it('shows the invite link and copies it', async () => {
    renderPage();
    const link = await screen.findByTestId('invite-link');
    expect(link).toHaveTextContent(`${window.location.origin}/join/ABCD2345`);

    await userEvent.click(screen.getByRole('button', { name: 'Copy' }));
    await waitFor(() =>
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith(`${window.location.origin}/join/ABCD2345`),
    );
    expect(showToast).toHaveBeenCalledWith(expect.objectContaining({ message: 'Invite link copied' }));
  });

  it('offers Share only when the browser can share, and shares the link', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    renderPage();
    await screen.findByTestId('invite-link');
    expect(screen.queryByRole('button', { name: 'Share' })).not.toBeInTheDocument();

    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    renderPage();
    const [shareButton] = await screen.findAllByRole('button', { name: 'Share' });
    await userEvent.click(shareButton);
    expect(share).toHaveBeenCalledWith(
      expect.objectContaining({ url: `${window.location.origin}/join/ABCD2345` }),
    );
  });

  it('regenerates the invite code only after confirming', async () => {
    regenerateInviteCode.mockResolvedValue('NEWCODE9');
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'New link' }));
    expect(regenerateInviteCode).not.toHaveBeenCalled();
    expect(screen.getByText(/current link and code stop working/i)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Create new link' }));
    await waitFor(() => expect(regenerateInviteCode).toHaveBeenCalledTimes(1));
  });

  it('lists pending requests with the requester email', async () => {
    renderPage();
    expect(await screen.findByText('Jordan')).toBeInTheDocument();
    expect(screen.getByText('jordan@example.com')).toBeInTheDocument();
  });

  it('says so when nobody is waiting', async () => {
    getJoinRequests.mockResolvedValue({ ...requests, requests: [] });
    renderPage();
    expect(await screen.findByText('No one is waiting to join.')).toBeInTheDocument();
  });

  it('approves a request as a new member', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Approve as new member' }));
    await waitFor(() => expect(approveJoinRequest).toHaveBeenCalledWith('r1', undefined));
  });

  it('approves and links to an existing unclaimed profile chosen in a dialog', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: /approve & link to existing profile/i }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/link jordan to an existing profile/i)).toBeInTheDocument();
    const confirm = within(dialog).getByRole('button', { name: 'Link and approve' });
    expect(confirm).toBeDisabled(); // nothing chosen yet

    await userEvent.click(within(dialog).getByRole('combobox'));
    await userEvent.click(await screen.findByRole('option', { name: 'Old Riley' }));
    await userEvent.click(confirm);

    await waitFor(() => expect(approveJoinRequest).toHaveBeenCalledWith('r1', 'u3'));
  });

  it('hides the link option when there are no unclaimed profiles', async () => {
    getJoinRequests.mockResolvedValue({ ...requests, unclaimed_profiles: [] });
    renderPage();
    await screen.findByRole('button', { name: 'Approve as new member' });
    expect(screen.queryByRole('button', { name: /link to existing profile/i })).not.toBeInTheDocument();
  });

  it('rejects a request', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(rejectJoinRequest).toHaveBeenCalledWith('r1'));
  });

  it('shows the server message when approving fails', async () => {
    approveJoinRequest.mockRejectedValue(
      Object.assign(new Error('409'), {
        isAxiosError: true,
        response: { status: 409, data: { error: 'This request was already decided or withdrawn' } },
      }),
    );
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Approve as new member' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/already decided or withdrawn/i);
  });

  it('promotes a member to admin', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Make admin Alex' }));
    await waitFor(() => expect(setMemberRole).toHaveBeenCalledWith('u2', 'admin'));
  });

  it('refuses client-side to demote the last admin', async () => {
    renderPage();
    expect(await screen.findByRole('button', { name: 'Remove admin from Sam' })).toBeDisabled();
  });

  it('demotes an admin while another admin remains', async () => {
    getCurrentGroup.mockResolvedValue({
      ...adminGroup,
      members: adminGroup.members.map((m) => (m.id === 'u2' ? { ...m, role: 'admin' as const } : m)),
    });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Remove admin from Alex' }));
    await waitFor(() => expect(setMemberRole).toHaveBeenCalledWith('u2', 'member'));
  });

  it('shows the server message when a role change is refused', async () => {
    setMemberRole.mockRejectedValue(
      Object.assign(new Error('409'), {
        isAxiosError: true,
        response: { status: 409, data: { error: 'A group needs at least one admin' } },
      }),
    );
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Make admin Alex' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/needs at least one admin/i);
  });
});

describe('MembersPage goal types tab', () => {
  const swimming = {
    id: 't1',
    name: 'Swimming',
    icon: 'wave',
    goal_type: 'accumulation',
    units: [{ id: 'u1', name: 'laps', to_base: 1, is_main: true, sort_order: 0 }],
    proposed_by: { id: 'u2', display_name: 'Alex' },
    created_at: '2026-11-30T10:00:00Z',
    waiting_goals: [{ id: 'g1', title: 'Swim 40 laps', unit: 'laps', target_value: 40, owner: { id: 'u2', display_name: 'Alex' } }],
    similar: [],
  };

  beforeEach(() => {
    asAdmin();
    getGoalTypeRequests.mockResolvedValue({ types: [swimming], units: [] });
  });

  it('shows Members and Goal types tabs with how many are waiting', async () => {
    renderPage();
    expect(await screen.findByRole('tab', { name: 'Members · 1 waiting' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByRole('tab', { name: 'Goal types · 1 waiting' })).toHaveAttribute('aria-selected', 'false');
  });

  it('drops the count when nothing is waiting', async () => {
    getJoinRequests.mockResolvedValue({ ...requests, requests: [] });
    getGoalTypeRequests.mockResolvedValue({ types: [], units: [] });
    renderPage();
    expect(await screen.findByRole('tab', { name: 'Members' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Goal types' })).toBeInTheDocument();
  });

  it('switches to the goal types and lists what is waiting', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('tab', { name: /^Goal types/ }));
    expect(await screen.findByRole('link', { name: /Swimming/ })).toHaveAttribute('href', '/members/types/type/t1');
    expect(screen.queryByText('Invite link')).not.toBeInTheDocument();
  });

  it('opens on the goal types tab from the link back from a review', async () => {
    renderPage('/members?tab=types');
    expect(await screen.findByRole('tab', { name: /^Goal types/ })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByRole('link', { name: /Swimming/ })).toBeInTheDocument();
  });
});

describe('MembersPage loading', () => {
  it('shows an error when the group cannot be loaded', async () => {
    selectedUser.mockReturnValue(ME);
    getCurrentGroup.mockRejectedValue(new Error('boom'));
    renderPage();
    expect(await screen.findByText(/could not load your group/i)).toBeInTheDocument();
  });
});
