import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { vi, describe, it, expect, beforeEach } from 'vitest';

const refreshMe = vi.fn();
const signOut = vi.fn();
const createGroup = vi.fn();
const lookupGroup = vi.fn();
const requestToJoin = vi.fn();

vi.mock('../../../context/UserContext', () => ({
  useUserContext: () => ({
    authUser: { id: 'a1', email: 'sam@example.com', name: 'Sam Smith' },
    refreshMe,
  }),
}));
vi.mock('../../../hooks/useSignOut', () => ({ useSignOut: () => signOut }));
vi.mock('../../../api/groups', () => ({
  createGroup: (...args: unknown[]) => createGroup(...args),
  lookupGroup: (...args: unknown[]) => lookupGroup(...args),
  requestToJoin: (...args: unknown[]) => requestToJoin(...args),
}));

import OnboardingScreen from '../OnboardingScreen';
import { recallInviteCode, rememberInviteCode } from '../../../utils/pendingInvite';

function renderScreen(initialCode?: string) {
  const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<OnboardingScreen initialCode={initialCode} />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function httpError(status: number) {
  return Object.assign(new Error(`HTTP ${status}`), { isAxiosError: true, response: { status } });
}

beforeEach(() => {
  [refreshMe, signOut, createGroup, lookupGroup, requestToJoin].forEach((m) => m.mockReset());
  refreshMe.mockResolvedValue(undefined);
  sessionStorage.clear();
});

describe('OnboardingScreen: choosing', () => {
  it('offers to create a group or join one, the claim-link hint and sign out', async () => {
    renderScreen();
    expect(screen.getByRole('button', { name: 'Create a group' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Join with an invite code' })).toBeInTheDocument();
    expect(
      screen.getByText(/already part of a group on family goals\? use the claim link your admin sent you/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/sam@example.com/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(signOut).toHaveBeenCalledTimes(1);
  });
});

describe('OnboardingScreen: create a group', () => {
  it('creates the group with the group name and my name, then re-reads /api/me', async () => {
    createGroup.mockResolvedValue({ id: 'u1' });
    renderScreen();
    await userEvent.click(screen.getByRole('button', { name: 'Create a group' }));

    // my name starts as the account name
    expect(screen.getByLabelText('Your name')).toHaveValue('Sam Smith');
    const submit = screen.getByRole('button', { name: 'Create group' });
    expect(submit).toBeDisabled(); // needs a group name

    await userEvent.type(screen.getByLabelText('Group name'), '  The Smiths ');
    await userEvent.clear(screen.getByLabelText('Your name'));
    await userEvent.type(screen.getByLabelText('Your name'), 'Sam');
    await userEvent.click(submit);

    await waitFor(() => expect(createGroup).toHaveBeenCalledWith('The Smiths', 'Sam'));
    await waitFor(() => expect(refreshMe).toHaveBeenCalled());
  });

  it('shows an error and stays on the form when creating fails', async () => {
    createGroup.mockRejectedValue(httpError(500));
    renderScreen();
    await userEvent.click(screen.getByRole('button', { name: 'Create a group' }));
    await userEvent.type(screen.getByLabelText('Group name'), 'The Smiths');
    await userEvent.click(screen.getByRole('button', { name: 'Create group' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/could not create the group/i);
    expect(refreshMe).not.toHaveBeenCalled();
  });

  it('re-reads /api/me instead of erroring when the server says I already have a profile (409)', async () => {
    createGroup.mockRejectedValue(httpError(409));
    renderScreen();
    await userEvent.click(screen.getByRole('button', { name: 'Create a group' }));
    await userEvent.type(screen.getByLabelText('Group name'), 'The Smiths');
    await userEvent.click(screen.getByRole('button', { name: 'Create group' }));

    await waitFor(() => expect(refreshMe).toHaveBeenCalled());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('goes back to the choice', async () => {
    renderScreen();
    await userEvent.click(screen.getByRole('button', { name: 'Create a group' }));
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('button', { name: 'Join with an invite code' })).toBeInTheDocument();
  });
});

describe('OnboardingScreen: join with a code', () => {
  it('looks the code up, shows the group, then sends the request with my name', async () => {
    lookupGroup.mockResolvedValue({ name: 'The Smiths', member_count: 3 });
    requestToJoin.mockResolvedValue(undefined);
    rememberInviteCode('ABCD2345');
    renderScreen();
    await userEvent.click(screen.getByRole('button', { name: 'Join with an invite code' }));

    await userEvent.type(screen.getByLabelText('Invite code'), 'abcd2345');
    expect(screen.queryByText('The Smiths')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));

    expect(await screen.findByText('The Smiths')).toBeInTheDocument();
    expect(screen.getByText(/3 members/)).toBeInTheDocument();
    expect(lookupGroup).toHaveBeenCalledWith('abcd2345');

    await userEvent.clear(screen.getByLabelText('Your name'));
    await userEvent.type(screen.getByLabelText('Your name'), 'Sam');
    await userEvent.click(screen.getByRole('button', { name: 'Send request' }));

    await waitFor(() => expect(requestToJoin).toHaveBeenCalledWith('abcd2345', 'Sam'));
    await waitFor(() => expect(refreshMe).toHaveBeenCalled());
    expect(recallInviteCode()).toBeNull(); // the remembered invite is used up
  });

  it('says so when the code matches no group', async () => {
    lookupGroup.mockRejectedValue(httpError(404));
    renderScreen();
    await userEvent.click(screen.getByRole('button', { name: 'Join with an invite code' }));
    await userEvent.type(screen.getByLabelText('Invite code'), 'NOPE');
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/doesn.t match any group/i);
    expect(screen.queryByRole('button', { name: 'Send request' })).not.toBeInTheDocument();
  });

  it('forgets the group preview when the code is edited', async () => {
    lookupGroup.mockResolvedValue({ name: 'The Smiths', member_count: 1 });
    renderScreen();
    await userEvent.click(screen.getByRole('button', { name: 'Join with an invite code' }));
    await userEvent.type(screen.getByLabelText('Invite code'), 'ABCD2345');
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByText('The Smiths')).toBeInTheDocument();
    expect(screen.getByText(/1 member$/)).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Invite code'), 'X');
    expect(screen.queryByText('The Smiths')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continue' })).toBeInTheDocument();
  });

  it('opens on the join step with the group already looked up when it has an initial code', async () => {
    lookupGroup.mockResolvedValue({ name: 'The Smiths', member_count: 3 });
    renderScreen('ABCD2345');

    expect(screen.getByLabelText('Invite code')).toHaveValue('ABCD2345');
    expect(await screen.findByText('The Smiths')).toBeInTheDocument();
    expect(lookupGroup).toHaveBeenCalledWith('ABCD2345');
    expect(screen.getByRole('button', { name: 'Send request' })).toBeInTheDocument();
  });

  it('shows an error when sending the request fails', async () => {
    lookupGroup.mockResolvedValue({ name: 'The Smiths', member_count: 3 });
    requestToJoin.mockRejectedValue(httpError(500));
    renderScreen('ABCD2345');
    await userEvent.click(await screen.findByRole('button', { name: 'Send request' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/could not send your request/i);
    expect(refreshMe).not.toHaveBeenCalled();
  });

  it('asks for a new link when the code stopped working before sending', async () => {
    lookupGroup.mockResolvedValue({ name: 'The Smiths', member_count: 3 });
    requestToJoin.mockRejectedValue(httpError(404));
    renderScreen('ABCD2345');
    await userEvent.click(await screen.findByRole('button', { name: 'Send request' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/no longer valid/i);
  });

  it('forgets a remembered invite when backing out to the choice', async () => {
    lookupGroup.mockResolvedValue({ name: 'The Smiths', member_count: 3 });
    rememberInviteCode('ABCD2345');
    renderScreen('ABCD2345');
    await userEvent.click(await screen.findByRole('button', { name: 'Back' }));
    expect(recallInviteCode()).toBeNull();
    expect(screen.getByRole('button', { name: 'Create a group' })).toBeInTheDocument();
  });
});
