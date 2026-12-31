import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';

const period = { selectedDay: '', periodKey: '', isToday: false, isFuture: false };
vi.mock('../../context/PeriodContext', () => ({ usePeriodContext: () => period }));

import { useSoFarPeriod } from '../useSoFarPeriod';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 31, 12));
});
afterEach(() => vi.useRealTimers());

describe('useSoFarPeriod', () => {
  it('follows a day that has come', () => {
    Object.assign(period, { selectedDay: '2026-12-10', periodKey: '2026-12', isToday: false, isFuture: false });
    expect(renderHook(() => useSoFarPeriod()).result.current).toEqual({ selectedDay: '2026-12-10', periodKey: '2026-12', isToday: false });
  });

  it('stays on today while a day ahead is picked', () => {
    Object.assign(period, { selectedDay: '2027-01-04', periodKey: '2027-01', isToday: false, isFuture: true });
    expect(renderHook(() => useSoFarPeriod()).result.current).toEqual({ selectedDay: '2026-12-31', periodKey: '2026-12', isToday: true });
  });
});
