import React from 'react';
import { renderHook, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { vi, describe, it, expect, beforeEach } from 'vitest';

const signOutMock = vi.fn();
vi.mock('../../lib/authClient', () => ({
  authClient: { signOut: () => signOutMock() },
}));

import { useSignOut } from '../useSignOut';
import { ME_QUERY_KEY } from '../useMe';

function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>;
}

function setup() {
  const queryClient = new QueryClient();
  queryClient.setQueryData(ME_QUERY_KEY, {
    authUser: { id: 'a1', email: 'a@example.com', name: 'A' },
    member: { id: 'u1' },
  });
  queryClient.setQueryData(['goals', 'u1'], [{ id: 'g1' }]);
  queryClient.setQueryData(['users'], [{ id: 'u1' }]);

  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/group']}>
        <Routes>
          <Route path="*" element={<>{children}<Where /></>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
  return { queryClient, wrapper };
}

beforeEach(() => {
  signOutMock.mockReset();
  signOutMock.mockResolvedValue({ data: { success: true }, error: null });
});

describe('useSignOut', () => {
  it('ends the session, clears cached data, marks /api/me signed out and goes to /', async () => {
    const { queryClient, wrapper } = setup();
    const { result } = renderHook(() => useSignOut(), { wrapper });

    await act(async () => {
      await result.current();
    });

    expect(signOutMock).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryData(['goals', 'u1'])).toBeUndefined();
    expect(queryClient.getQueryData(['users'])).toBeUndefined();
    expect(queryClient.getQueryData(ME_QUERY_KEY)).toEqual({ authUser: null, member: null });
  });

  it('navigates to the sign-in screen at /', async () => {
    const { wrapper } = setup();
    const { result } = renderHook(
      () => ({ signOut: useSignOut(), path: useLocation().pathname }),
      { wrapper },
    );
    expect(result.current.path).toBe('/group');

    await act(async () => {
      await result.current.signOut();
    });
    expect(result.current.path).toBe('/');
  });

  it('still signs out locally when the server call fails', async () => {
    signOutMock.mockRejectedValue(new Error('offline'));
    const { queryClient, wrapper } = setup();
    const { result } = renderHook(() => useSignOut(), { wrapper });

    await act(async () => {
      await result.current();
    });

    expect(queryClient.getQueryData(ME_QUERY_KEY)).toEqual({ authUser: null, member: null });
  });
});
