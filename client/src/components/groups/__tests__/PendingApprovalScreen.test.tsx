import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';

const refreshMe = vi.fn();
const signOut = vi.fn();
const cancelJoinRequest = vi.fn();

vi.mock('../../../context/UserContext', () => ({
  useUserContext: () => ({
    authUser: { id: 'a1', email: 'sam@example.com', name: 'Sam' },
    pendingRequest: { id: 'r1', group_name: 'The Smiths', created_at: '2026-01-01T00:00:00Z' },
    refreshMe,
  }),
}));
vi.mock('../../../hooks/useSignOut', () => ({ useSignOut: () => signOut }));
vi.mock('../../../api/groups', () => ({
  cancelJoinRequest: () => cancelJoinRequest(),
}));

import PendingApprovalScreen, { POLL_INTERVAL_MS } from '../PendingApprovalScreen';

function renderScreen() {
  const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <PendingApprovalScreen />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  [refreshMe, signOut, cancelJoinRequest].forEach((m) => m.mockReset());
  refreshMe.mockResolvedValue(undefined);
});
afterEach(() => {
  vi.useRealTimers();
});

describe('PendingApprovalScreen', () => {
  it('names the group being waited on', () => {
    renderScreen();
    expect(screen.getByText('Waiting for The Smiths to approve you')).toBeInTheDocument();
    expect(screen.getByText(/sam@example.com/)).toBeInTheDocument();
  });

  it('looks again when the window regains focus', () => {
    renderScreen();
    expect(refreshMe).not.toHaveBeenCalled();
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(refreshMe).toHaveBeenCalledTimes(1);
  });

  it('looks again every ~20 seconds, and stops once it is gone', () => {
    vi.useFakeTimers();
    const { unmount } = renderScreen();

    act(() => {
      vi.advanceTimersByTime(POLL_INTERVAL_MS);
    });
    expect(refreshMe).toHaveBeenCalledTimes(1);
    act(() => {
      vi.advanceTimersByTime(POLL_INTERVAL_MS);
    });
    expect(refreshMe).toHaveBeenCalledTimes(2);

    unmount();
    act(() => {
      vi.advanceTimersByTime(POLL_INTERVAL_MS * 3);
    });
    expect(refreshMe).toHaveBeenCalledTimes(2);
  });

  it('cancels the request and re-reads /api/me', async () => {
    cancelJoinRequest.mockResolvedValue(undefined);
    renderScreen();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel request' }));

    await waitFor(() => expect(cancelJoinRequest).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(refreshMe).toHaveBeenCalled());
  });

  it('shows an error when cancelling fails', async () => {
    cancelJoinRequest.mockRejectedValue(new Error('boom'));
    renderScreen();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel request' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not cancel/i);
  });

  it('signs out', async () => {
    renderScreen();
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(signOut).toHaveBeenCalledTimes(1);
  });
});
