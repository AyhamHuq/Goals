import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { makeGoal as baseGoal } from '../../test/makeGoal';
import { act, renderHook } from '@testing-library/react';
import type { GoalWithProgress, PersonalDashboardResponse } from '../../types';

const history = vi.fn();
vi.mock('../useHistory', () => ({
  useHistoryDetail: (userId: string | undefined, periodKey: string | undefined) => history(userId, periodKey),
}));

import { useNewMonth, useWelcomeBack } from '../useTodayScreens';
import { newMonthKey, welcomeBackKey } from '../../utils/dismissals';

function goal(over: Partial<GoalWithProgress> = {}): GoalWithProgress {
  return baseGoal({
    id: 'g',
    user_id: 'me',
    category_id: 'c1',
    period_key: '2026-12',
    title: 'Goal',
    category: null,
    target_value: 100,
    unit: 'miles',
    frequency_type: 'total',
    goal_type: 'accumulation',
    start_value: null,
    status: 'active',
    status_reason: null,
    status_note: null,
    status_decided_by: null,
    status_decided_at: null,
    current_value: 10,
    expected_value: null,
    percentage: 10,
    on_track: null,
    recent_entries: [],
    day_entries: [],
    day_entry_count: 0,
    like_count: 0,
    liked_by: [],
    ...over,
  });
}

function dashboard(over: Partial<PersonalDashboardResponse> = {}): PersonalDashboardResponse {
  return {
    period_key: '2026-12',
    days_in_month: 31,
    days_elapsed: 17,
    weeks_elapsed: 2.4,
    streak: 0,
    day_completed: false,
    selected_day: '2026-12-17',
    last_logged_on: '2026-12-10',
    goals: [goal()],
    upcoming: [],
    ended: [],
    active_challenge: null,
    ...over,
  };
}

const ctx = (over: Record<string, unknown> = {}) => ({
  meId: 'me',
  viewedUserId: 'me',
  data: dashboard(),
  day: '2026-12-17',
  viewingToday: true,
  suppressed: false,
  ...over,
});

beforeEach(() => {
  localStorage.clear();
  history.mockReturnValue({ data: undefined, isLoading: false });
});
afterEach(() => vi.restoreAllMocks());

describe('useWelcomeBack', () => {
  it('shows after 3 or more days without a log, with active goals this month', () => {
    expect(renderHook(() => useWelcomeBack(ctx())).result.current.show).toBe(true);
    expect(renderHook(() => useWelcomeBack(ctx({ data: dashboard({ last_logged_on: '2026-12-14' }) }))).result.current.show).toBe(true);
  });

  it('does not show for a lapse shorter than 3 days, or when nothing was ever logged', () => {
    expect(renderHook(() => useWelcomeBack(ctx({ data: dashboard({ last_logged_on: '2026-12-15' }) }))).result.current.show).toBe(false);
    expect(renderHook(() => useWelcomeBack(ctx({ data: dashboard({ last_logged_on: null }) }))).result.current.show).toBe(false);
  });

  it('needs active goals this month', () => {
    const none = dashboard({ goals: [] });
    const waiting = dashboard({ goals: [goal({ status: 'pending' })] });
    expect(renderHook(() => useWelcomeBack(ctx({ data: none }))).result.current.show).toBe(false);
    expect(renderHook(() => useWelcomeBack(ctx({ data: waiting }))).result.current.show).toBe(false);
  });

  it('does not show on the last day of the month (nothing left to plan)', () => {
    const last = dashboard({ days_elapsed: 31, selected_day: '2026-12-31' });
    expect(renderHook(() => useWelcomeBack(ctx({ data: last, day: '2026-12-31' }))).result.current.show).toBe(false);
  });

  it("never shows on someone else's profile, on another day than today, or in the way of a deep link", () => {
    expect(renderHook(() => useWelcomeBack(ctx({ viewedUserId: 'layla' }))).result.current.show).toBe(false);
    expect(renderHook(() => useWelcomeBack(ctx({ viewingToday: false }))).result.current.show).toBe(false);
    expect(renderHook(() => useWelcomeBack(ctx({ suppressed: true }))).result.current.show).toBe(false);
    expect(renderHook(() => useWelcomeBack(ctx({ data: undefined }))).result.current.show).toBe(false);
  });

  it('stays dismissed for this lapse, keyed by the last log date, and comes back for the next one', () => {
    const { result, rerender } = renderHook((c) => useWelcomeBack(c), { initialProps: ctx() });
    expect(result.current.show).toBe(true);
    act(() => result.current.dismiss());
    expect(result.current.show).toBe(false);
    expect(localStorage.getItem(welcomeBackKey('me'))).toBe('2026-12-10');

    // A new visit still remembers it
    expect(renderHook(() => useWelcomeBack(ctx())).result.current.show).toBe(false);

    // The member logged on the 11th and lapsed again: a new lapse
    rerender(ctx({ data: dashboard({ last_logged_on: '2026-12-11' }) }));
    expect(result.current.show).toBe(true);
  });

  it('still dismisses when storage is unavailable', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const { result } = renderHook(() => useWelcomeBack(ctx()));
    act(() => result.current.dismiss());
    expect(result.current.show).toBe(false);
  });
});

describe('useNewMonth', () => {
  const NOV = [
    goal({ id: 'a', period_key: '2026-11', category_id: 'c1', percentage: 100 }),
    goal({ id: 'b', period_key: '2026-11', category_id: 'c2', percentage: 50 }),
  ];
  const day2 = (over: Record<string, unknown> = {}) =>
    ctx({ day: '2026-12-02', data: dashboard({ goals: [], days_elapsed: 2, selected_day: '2026-12-02' }), ...over });

  beforeEach(() => history.mockReturnValue({ data: { goals: NOV }, isLoading: false }));

  it('shows in the first week when this month has no goals and last month had some', () => {
    const { result } = renderHook(() => useNewMonth(day2()));
    expect(result.current.show).toBe(true);
    expect(result.current.candidates.map((g) => g.id)).toEqual(['a', 'b']);
    expect(history).toHaveBeenCalledWith('me', '2026-11');
  });

  it('shows on day 7 but not on day 8', () => {
    const seven = day2({ day: '2026-12-07' });
    expect(renderHook(() => useNewMonth(seven)).result.current.show).toBe(true);
    const eight = day2({ day: '2026-12-08' });
    expect(renderHook(() => useNewMonth(eight)).result.current.show).toBe(false);
  });

  it('does not show when this month already has goals', () => {
    const has = day2({ data: dashboard({ goals: [goal()], days_elapsed: 2 }) });
    expect(renderHook(() => useNewMonth(has)).result.current.show).toBe(false);
  });

  it('does not show when last month had no active goals', () => {
    history.mockReturnValue({ data: { goals: [] }, isLoading: false });
    expect(renderHook(() => useNewMonth(day2())).result.current.show).toBe(false);
    history.mockReturnValue({ data: { goals: [goal({ status: 'rejected' })] }, isLoading: false });
    expect(renderHook(() => useNewMonth(day2())).result.current.show).toBe(false);
  });

  it("never shows on someone else's profile or in the way of a deep link", () => {
    expect(renderHook(() => useNewMonth(day2({ viewedUserId: 'layla' }))).result.current.show).toBe(false);
    expect(renderHook(() => useNewMonth(day2({ suppressed: true }))).result.current.show).toBe(false);
    expect(renderHook(() => useNewMonth(day2({ viewingToday: false }))).result.current.show).toBe(false);
  });

  it('is loading while last month is fetched, and does not look at history when it cannot show', () => {
    history.mockReturnValue({ data: undefined, isLoading: true });
    const { result } = renderHook(() => useNewMonth(day2()));
    expect(result.current.loading).toBe(true);
    expect(result.current.show).toBe(false);

    history.mockClear();
    renderHook(() => useNewMonth(day2({ day: '2026-12-20' })));
    expect(history).toHaveBeenCalledWith(undefined, undefined);
  });

  it('stays dismissed for the month', () => {
    const { result } = renderHook(() => useNewMonth(day2()));
    act(() => result.current.dismiss());
    expect(result.current.show).toBe(false);
    expect(localStorage.getItem(newMonthKey('me'))).toBe('2026-12');
    expect(renderHook(() => useNewMonth(day2())).result.current.show).toBe(false);
  });

  it('keeps showing after a first goal is added, minus the types that now have a goal', () => {
    const { result, rerender } = renderHook((c) => useNewMonth(c), { initialProps: day2() });
    expect(result.current.show).toBe(true);

    const added = day2({ data: dashboard({ goals: [goal({ id: 'new', category_id: 'c1' })], days_elapsed: 2 }) });
    rerender(added);
    expect(result.current.show).toBe(true);
    expect(result.current.candidates.map((g) => g.id)).toEqual(['b']);

    // Everything carried over (or a goal of every type added): nothing left to offer
    rerender(day2({ data: dashboard({ goals: [goal({ category_id: 'c1' }), goal({ category_id: 'c2' })], days_elapsed: 2 }) }));
    expect(result.current.show).toBe(false);
  });
});

describe('useNewMonth and goals set ahead', () => {
  const NOV = [
    goal({ id: 'a', period_key: '2026-11', category_id: 'c1' }),
    goal({ id: 'b', period_key: '2026-11', category_id: 'c2' }),
  ];
  const withGoalMadeOn = (created_at: string) =>
    ctx({ day: '2026-12-02', data: dashboard({ goals: [goal({ category_id: 'c1', created_at })], selected_day: '2026-12-02' }) });

  it('still offers the rest to someone who set a goal for the month before it began', () => {
    history.mockReturnValue({ data: { goals: NOV }, isLoading: false });
    const { result } = renderHook(() => useNewMonth(withGoalMadeOn('2026-11-28T15:00:00Z')));
    expect(result.current.show).toBe(true);
    expect(result.current.candidates.map((g) => g.id)).toEqual(['b']);
    expect(renderHook(() => useNewMonth(withGoalMadeOn('2026-12-01T15:00:00Z'))).result.current.show).toBe(false);
  });
});

describe('useNewMonth and longer goals', () => {
  const long = (over: Partial<GoalWithProgress> = {}) =>
    goal({ id: 'long', category_id: 'c1', start_date: '2026-10-01', end_date: '2027-03-31', ...over });

  it('still offers carry-over to someone with only a longer goal, and never carries it over', () => {
    history.mockReturnValue({
      data: {
        goals: [
          long(),
          goal({ id: 'month', period_key: '2026-11', category_id: 'c1' }),
          goal({ id: 'season', period_key: '2026-11', category_id: 'c2', season: { id: 's', name: 'Ramadan' } }),
        ],
      },
      isLoading: false,
    });
    const { result } = renderHook(() =>
      useNewMonth(ctx({ day: '2026-12-02', data: dashboard({ goals: [long()], selected_day: '2026-12-02' }) })),
    );
    expect(result.current.show).toBe(true);
    expect(result.current.candidates.map((g) => g.id)).toEqual(['month']);
    expect(result.current.covered).toEqual({ month: 'Goal' });
  });
});
