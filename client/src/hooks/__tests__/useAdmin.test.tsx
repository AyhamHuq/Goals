import React from 'react';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { vi, describe, it, expect, beforeEach } from 'vitest';

const api = vi.hoisted(() => ({
  getAdminOverview: vi.fn(),
  getAdminTrends: vi.fn(),
  getAdminHeatmap: vi.fn(),
  getAdminUsers: vi.fn(),
  getAdminUserDetail: vi.fn(),
  getAdminGoalDetail: vi.fn(),
  getAdminEngagement: vi.fn(),
  getAdminNotifications: vi.fn(),
}));
vi.mock('../../api/admin', () => api);

import {
  useAdminOverview, useAdminTrends, useAdminHeatmap, useAdminUsers,
  useAdminUserDetail, useAdminGoalDetail, useAdminEngagement, useAdminNotifications,
} from '../useAdmin';

const G1 = '11111111-1111-4111-8111-111111111111';
const G2 = '22222222-2222-4222-8222-222222222222';

let client: QueryClient;
const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  Object.values(api).forEach(f => f.mockReset().mockResolvedValue({}));
});

// [name, hook call (given a group), the api fn it should call, expected trailing api args]
const cases: Array<[string, (g?: string) => unknown, keyof typeof api, unknown[]]> = [
  ['overview', g => useAdminOverview('2026-04-01', '2026-04-30', g), 'getAdminOverview', ['2026-04-01', '2026-04-30']],
  ['trends', g => useAdminTrends('2026-04-01', '2026-04-30', 'day', g), 'getAdminTrends', ['2026-04-01', '2026-04-30', 'day']],
  ['heatmap', g => useAdminHeatmap(2026, undefined, g), 'getAdminHeatmap', [2026, undefined]],
  ['users', g => useAdminUsers('2026-04-01', '2026-04-30', g), 'getAdminUsers', ['2026-04-01', '2026-04-30']],
  ['user detail', g => useAdminUserDetail('u1', '2026-04-01', '2026-04-30', g), 'getAdminUserDetail', ['u1', '2026-04-01', '2026-04-30']],
  ['goal detail', g => useAdminGoalDetail('goal1', g), 'getAdminGoalDetail', ['goal1']],
  ['engagement', g => useAdminEngagement('2026-04-01', '2026-04-30', g), 'getAdminEngagement', ['2026-04-01', '2026-04-30']],
  ['notifications', g => useAdminNotifications(g), 'getAdminNotifications', []],
];

describe.each(cases)('%s query', (_name, useHook, fn, leading) => {
  it('passes the group to the API', async () => {
    renderHook(() => useHook(G1), { wrapper });
    await waitFor(() => expect(api[fn]).toHaveBeenCalledWith(...leading, G1));
  });

  it('keys the cache by group so switching groups refetches', async () => {
    const { rerender } = renderHook(({ g }: { g?: string }) => useHook(g), { wrapper, initialProps: { g: G1 } });
    await waitFor(() => expect(api[fn]).toHaveBeenCalledTimes(1));
    rerender({ g: G2 });
    await waitFor(() => expect(api[fn]).toHaveBeenCalledTimes(2));
    expect(api[fn]).toHaveBeenLastCalledWith(...leading, G2);
    const keys = client.getQueryCache().getAll().map(q => JSON.stringify(q.queryKey));
    expect(keys.some(k => k.includes(G1))).toBe(true);
    expect(keys.some(k => k.includes(G2))).toBe(true);
  });

  it('asks for all groups when none is selected', async () => {
    renderHook(() => useHook(undefined), { wrapper });
    await waitFor(() => expect(api[fn]).toHaveBeenCalledWith(...leading, undefined));
  });
});
