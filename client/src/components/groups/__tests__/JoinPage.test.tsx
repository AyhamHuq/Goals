import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import type { User } from '../../../types';

const userContext = vi.fn();
const authScreenProps = vi.fn();
const onboardingProps = vi.fn();
const lookupGroup = vi.fn();

vi.mock('../../../context/UserContext', () => ({ useUserContext: () => userContext() }));
vi.mock('../../../api/groups', () => ({ lookupGroup: (code: string) => lookupGroup(code) }));
vi.mock('../../auth/AuthScreen', () => ({
  default: (props: Record<string, unknown>) => {
    authScreenProps(props);
    return <div>sign-in screen</div>;
  },
}));
vi.mock('../OnboardingScreen', () => ({
  default: (props: Record<string, unknown>) => {
    onboardingProps(props);
    return <div>onboarding screen</div>;
  },
}));

import JoinPage from '../JoinPage';
import { recallInviteCode } from '../../../utils/pendingInvite';

const authUser = { id: 'a1', email: 'sam@example.com', name: 'Sam' };
const refreshMe = vi.fn();
const base = {
  authLoading: false,
  authUser: null,
  selectedUser: null,
  pendingRequest: null,
  refreshMe,
};

function renderAt(path = '/join/ABCD2345') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/join/:code" element={<JoinPage />} />
        <Route path="/dashboard" element={<div>dashboard page</div>} />
        <Route path="/" element={<div>home page</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  [userContext, authScreenProps, onboardingProps, refreshMe, lookupGroup].forEach((m) => m.mockReset());
  lookupGroup.mockResolvedValue({ name: 'The Smiths', member_count: 5 });
  sessionStorage.clear();
});

describe('JoinPage (/join/:code)', () => {
  it('signed out: shows the invite landing with the group and keeps the code for the detour', async () => {
    userContext.mockReturnValue(base);
    renderAt();

    expect(await screen.findByRole('heading', { name: 'Join The Smiths on Family Goals' })).toBeInTheDocument();
    expect(screen.getByText('5 members')).toBeInTheDocument();
    expect(lookupGroup).toHaveBeenCalledWith('ABCD2345');
    expect(recallInviteCode()).toBe('ABCD2345');
    expect(screen.queryByText('sign-in screen')).not.toBeInTheDocument();
  });

  it('signed out: "I already have an account" opens sign-in that returns here', async () => {
    userContext.mockReturnValue(base);
    renderAt();
    await userEvent.click(screen.getByRole('button', { name: 'I already have an account' }));

    expect(screen.getByText('sign-in screen')).toBeInTheDocument();
    expect(authScreenProps).toHaveBeenCalledWith(
      expect.objectContaining({ callbackURL: '/join/ABCD2345', showDemoAccounts: false, defaultMode: 'signin' }),
    );
  });

  it('signed out: "Create account" opens sign-up', async () => {
    userContext.mockReturnValue(base);
    renderAt();
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(authScreenProps).toHaveBeenCalledWith(expect.objectContaining({ defaultMode: 'signup' }));
  });

  it('signed out: still offers sign-in when the code cannot be looked up', async () => {
    lookupGroup.mockRejectedValue(new Error('404'));
    userContext.mockReturnValue(base);
    renderAt();
    expect(await screen.findByRole('heading', { name: 'Join a group on Family Goals' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'I already have an account' })).toBeInTheDocument();
  });

  it('signed out: re-reads /api/me after signing in', async () => {
    userContext.mockReturnValue(base);
    renderAt();
    await userEvent.click(screen.getByRole('button', { name: 'I already have an account' }));
    authScreenProps.mock.calls[0][0].onSuccess();
    expect(refreshMe).toHaveBeenCalledTimes(1);
  });

  it('signed in without a profile: opens the join step with the code', () => {
    userContext.mockReturnValue({ ...base, authUser });
    renderAt();
    expect(screen.getByText('onboarding screen')).toBeInTheDocument();
    expect(onboardingProps).toHaveBeenCalledWith({ initialCode: 'ABCD2345' });
  });

  it('request already sent: goes to the waiting screen at /', () => {
    userContext.mockReturnValue({
      ...base,
      authUser,
      pendingRequest: { id: 'r1', group_name: 'The Smiths', created_at: '2026-01-01T00:00:00Z' },
    });
    renderAt();
    expect(screen.getByText('home page')).toBeInTheDocument();
  });

  it('already a member: says so and links to the dashboard', async () => {
    userContext.mockReturnValue({ ...base, authUser, selectedUser: { id: 'u1' } as User });
    renderAt();

    expect(screen.getByText(/you.re already in a group/i)).toBeInTheDocument();
    expect(screen.queryByText('onboarding screen')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Go to my goals' }));
    expect(screen.getByText('dashboard page')).toBeInTheDocument();
  });

  it('shows a loader while /api/me is loading', () => {
    userContext.mockReturnValue({ ...base, authLoading: true });
    renderAt();
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    expect(screen.queryByText('sign-in screen')).not.toBeInTheDocument();
  });
});
