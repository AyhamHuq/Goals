import React from 'react';
import { render, screen, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import type { User } from '../../types';

const getMe = vi.fn();
const getUsers = vi.fn();
const touchUser = vi.fn();

vi.mock('../../api/auth', () => ({ getMe: () => getMe() }));
vi.mock('../../api/users', () => ({
  getUsers: () => getUsers(),
  touchUser: (id: string, timezone?: string) => touchUser(id, timezone),
}));

import { UserProvider, useUserContext } from '../UserContext';
import apiClient from '../../api/client';
import { ME_QUERY_KEY } from '../../hooks/useMe';

const alice = { id: 'u1', display_name: 'Alice', group_id: 'g1' } as User;
const bob = { id: 'u2', display_name: 'Bob', group_id: 'g1' } as User;
const authUser = { id: 'a1', email: 'alice@example.com', name: 'Alice' };

function Probe() {
  const { selectedUser, users, usersLoading, authUser: au, authLoading, refreshMe } = useUserContext();
  return (
    <div>
      <div data-testid="selected">{selectedUser?.display_name ?? 'none'}</div>
      <div data-testid="auth">{au?.email ?? 'signed-out'}</div>
      <div data-testid="users">{users.map((u) => u.display_name).join(',')}</div>
      <div data-testid="loading">{String(usersLoading)}</div>
      <div data-testid="authloading">{String(authLoading)}</div>
      <button onClick={() => void refreshMe()}>refresh</button>
    </div>
  );
}

let queryClient: QueryClient;

function renderProvider() {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <UserProvider>
        <Probe />
      </UserProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  getMe.mockReset();
  getUsers.mockReset();
  touchUser.mockReset();
  touchUser.mockResolvedValue(undefined);
});

describe('UserProvider', () => {
  it('exposes the signed-in member as selectedUser and their group as users', async () => {
    getMe.mockResolvedValue({ authUser, member: alice });
    getUsers.mockResolvedValue([alice, bob]);
    renderProvider();

    expect(screen.getByTestId('loading')).toHaveTextContent('true');
    await waitFor(() => expect(screen.getByTestId('loading')).toHaveTextContent('false'));
    expect(screen.getByTestId('selected')).toHaveTextContent('Alice');
    expect(screen.getByTestId('users')).toHaveTextContent('Alice,Bob');
    expect(screen.getByTestId('auth')).toHaveTextContent('alice@example.com');
  });

  it('records activity once for the member', async () => {
    getMe.mockResolvedValue({ authUser, member: alice });
    getUsers.mockResolvedValue([alice]);
    renderProvider();
    await waitFor(() => expect(touchUser).toHaveBeenCalledWith('u1', expect.any(String)));
    expect(touchUser).toHaveBeenCalledTimes(1);
  });

  it("reports the browser's time zone with the touch", async () => {
    const spy = vi
      .spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions')
      .mockReturnValue({ timeZone: 'Asia/Kolkata' } as Intl.ResolvedDateTimeFormatOptions);
    try {
      getMe.mockResolvedValue({ authUser, member: alice });
      getUsers.mockResolvedValue([alice]);
      renderProvider();
      await waitFor(() => expect(touchUser).toHaveBeenCalledWith('u1', 'Asia/Kolkata'));
    } finally {
      spy.mockRestore();
    }
  });

  it('has no selectedUser and fetches no member list when signed out', async () => {
    getMe.mockResolvedValue({ authUser: null, member: null });
    renderProvider();
    await waitFor(() => expect(screen.getByTestId('authloading')).toHaveTextContent('false'));
    expect(screen.getByTestId('selected')).toHaveTextContent('none');
    expect(screen.getByTestId('auth')).toHaveTextContent('signed-out');
    expect(screen.getByTestId('loading')).toHaveTextContent('false');
    expect(getUsers).not.toHaveBeenCalled();
    expect(touchUser).not.toHaveBeenCalled();
  });

  it('knows the login but has no selectedUser when there is no profile', async () => {
    getMe.mockResolvedValue({ authUser, member: null });
    renderProvider();
    await waitFor(() => expect(screen.getByTestId('authloading')).toHaveTextContent('false'));
    expect(screen.getByTestId('auth')).toHaveTextContent('alice@example.com');
    expect(screen.getByTestId('selected')).toHaveTextContent('none');
    expect(getUsers).not.toHaveBeenCalled();
  });

  it('refreshMe re-reads /api/me (after sign-in or claiming a profile)', async () => {
    getMe.mockResolvedValueOnce({ authUser: null, member: null });
    renderProvider();
    await waitFor(() => expect(screen.getByTestId('authloading')).toHaveTextContent('false'));

    getMe.mockResolvedValue({ authUser, member: alice });
    getUsers.mockResolvedValue([alice]);
    await act(async () => {
      screen.getByText('refresh').click();
    });
    await waitFor(() => expect(screen.getByTestId('selected')).toHaveTextContent('Alice'));
  });

  it('falls back to signed-out when any API call answers 401', async () => {
    getMe.mockResolvedValue({ authUser, member: alice });
    getUsers.mockResolvedValue([alice]);
    renderProvider();
    await waitFor(() => expect(screen.getByTestId('selected')).toHaveTextContent('Alice'));

    const adapter = apiClient.defaults.adapter;
    apiClient.defaults.adapter = async (config) => {
      throw Object.assign(new Error('401'), {
        isAxiosError: true,
        config,
        response: { status: 401, data: { error: 'Unauthorized' }, config },
      });
    };
    try {
      await act(async () => {
        await apiClient.get('/goals').catch(() => undefined);
      });
    } finally {
      apiClient.defaults.adapter = adapter;
    }

    await waitFor(() => expect(screen.getByTestId('selected')).toHaveTextContent('none'));
    expect(screen.getByTestId('auth')).toHaveTextContent('signed-out');
    expect(queryClient.getQueryData(ME_QUERY_KEY)).toEqual({ authUser: null, member: null });
  });
});
