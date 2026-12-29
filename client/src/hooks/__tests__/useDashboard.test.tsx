import React from 'react';
import { renderHook, act, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';

const getPersonalDashboard = vi.fn();
vi.mock('../../api/dashboard', () => ({
  getPersonalDashboard: (...args: unknown[]) => getPersonalDashboard(...args),
  getGroupDashboard: vi.fn(),
}));

import { PENDING_POLL_MS, usePersonalDashboard } from '../useDashboard';

const dashboard = (...statuses: string[]) => ({ goals: statuses.map((status, i) => ({ id: `g${i}`, status })) });

function setup() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return renderHook(() => usePersonalDashboard('u1', '2026-12', '2026-12-02'), { wrapper });
}

const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
  getPersonalDashboard.mockReset();
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('usePersonalDashboard', () => {
  it('keeps checking while a goal waits for an admin, so the decision shows up by itself', async () => {
    getPersonalDashboard.mockResolvedValueOnce(dashboard('active', 'pending'));
    getPersonalDashboard.mockResolvedValue(dashboard('active', 'active'));
    const { result } = setup();
    await waitFor(() => expect(result.current.data?.goals[1].status).toBe('pending'));

    await tick(PENDING_POLL_MS);

    await waitFor(() => expect(result.current.data?.goals[1].status).toBe('active'));
  });

  it('stops checking once nothing is waiting', async () => {
    getPersonalDashboard.mockResolvedValue(dashboard('active', 'active'));
    const { result } = setup();
    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(getPersonalDashboard).toHaveBeenCalledTimes(1);

    await tick(PENDING_POLL_MS * 3);

    expect(getPersonalDashboard).toHaveBeenCalledTimes(1);
  });

  it('does not poll for a goal that was refused, which will not change by itself', async () => {
    getPersonalDashboard.mockResolvedValue(dashboard('rejected'));
    const { result } = setup();
    await waitFor(() => expect(result.current.data).toBeDefined());

    await tick(PENDING_POLL_MS * 3);

    expect(getPersonalDashboard).toHaveBeenCalledTimes(1);
  });
});

describe('usePersonalDashboard, a goal that starts later', () => {
  it('keeps checking while it waits for an admin', async () => {
    getPersonalDashboard.mockResolvedValue({ goals: [], upcoming: [{ id: 'g1', status: 'pending' }] });
    const { result } = setup();
    await waitFor(() => expect(result.current.data).toBeDefined());

    await tick(PENDING_POLL_MS);

    expect(getPersonalDashboard).toHaveBeenCalledTimes(2);
  });
});
