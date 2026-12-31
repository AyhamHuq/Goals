import { describe, it, expect } from 'vitest';
import { makeGoal as baseGoal } from '../../test/makeGoal';
import type { GoalWithProgress } from '../../types';
import {
  paceStatus,
  paceTickPct,
  paceDeltaText,
  projectFinish,
  quickAmounts,
  todayLoggedText,
  progressSeries,
  goalFigures,
} from '../pace';

function makeGoal(overrides: Partial<GoalWithProgress> = {}): GoalWithProgress {
  return baseGoal({
    id: 'g1',
    user_id: 'u1',
    category_id: null,
    period_key: '2026-11',
    title: 'Read 300 pages',
    category: null,
    target_value: 300,
    unit: 'pages',
    frequency_type: 'total',
    goal_type: 'accumulation',
    start_value: null,
    current_value: 182,
    expected_value: 170,
    percentage: 60.67,
    on_track: true,
    recent_entries: [],
    day_entries: [],
    day_entry_count: 0,
    like_count: 0,
    liked_by: [],
    ...overrides,
  });
}

/** The day the goals are looked at */
const DAY = '2026-11-17';

const weight = (overrides: Partial<GoalWithProgress> = {}) =>
  makeGoal({
    title: 'Get from 192 to 185 lbs',
    goal_type: 'measurement',
    unit: 'lbs',
    start_value: 192,
    target_value: 185,
    current_value: 188.4,
    expected_value: 188,
    percentage: 51.43,
    on_track: false,
    ...overrides,
  });

describe('paceStatus', () => {
  it('is null when the server has no pace for the goal', () => {
    expect(paceStatus(makeGoal({ on_track: null, expected_value: null }), DAY)).toBeNull();
  });

  it('is "on" when on track', () => {
    expect(paceStatus(makeGoal(), DAY)).toBe('on');
  });

  it('is "close" when behind but at least 80% of the expected amount', () => {
    expect(paceStatus(makeGoal({ current_value: 140, expected_value: 170, on_track: false }), DAY)).toBe('close');
  });

  it('is "behind" below 80% of the expected amount', () => {
    expect(paceStatus(makeGoal({ current_value: 100, expected_value: 170, on_track: false }), DAY)).toBe('behind');
  });

  it('measures a measurement goal by the share of the expected change made', () => {
    // expected to have moved 4 lbs (192 → 188), moved 3.6 (→ 188.4): 90%
    expect(paceStatus(weight(), DAY)).toBe('close');
    // moved only 1 lb of the expected 4
    expect(paceStatus(weight({ current_value: 191 }), DAY)).toBe('behind');
    expect(paceStatus(weight({ current_value: 187.5, on_track: true }), DAY)).toBe('on');
  });
});

describe('paceTickPct', () => {
  it('places the tick at the expected share of the monthly target', () => {
    expect(paceTickPct(makeGoal(), DAY)).toBeCloseTo(56.67, 1);
  });

  it('is null without an expected value', () => {
    expect(paceTickPct(makeGoal({ expected_value: null, on_track: null }), DAY)).toBeNull();
  });

  it('uses the expected share of the change for measurement goals', () => {
    expect(paceTickPct(weight(), DAY)).toBeCloseTo(57.14, 1); // 4 of 7 lbs
  });

  it('clamps to 0–100', () => {
    expect(paceTickPct(makeGoal({ expected_value: 400 }), DAY)).toBe(100);
  });
});

describe('paceDeltaText', () => {
  it('says how far ahead an accumulation goal is', () => {
    expect(paceDeltaText(makeGoal(), DAY)).toBe('12 pages ahead of pace');
  });

  it('says how far behind it is', () => {
    expect(paceDeltaText(makeGoal({ current_value: 115, expected_value: 170, on_track: false }), DAY)).toBe(
      '55 pages behind pace',
    );
  });

  it('has a short form for tight layouts', () => {
    expect(paceDeltaText(makeGoal(), DAY, { short: true })).toBe('12 pages ahead');
  });

  it('works in the direction of a measurement goal', () => {
    expect(paceDeltaText(weight(), DAY)).toBe('0.4 lbs behind pace');
    expect(paceDeltaText(weight({ current_value: 187, on_track: true }), DAY)).toBe('1 lbs ahead of pace');
  });

  it('reads "Right on pace" when there is no difference', () => {
    expect(paceDeltaText(makeGoal({ current_value: 170 }), DAY)).toBe('Right on pace');
  });

  it('is null when the goal has no pace', () => {
    expect(paceDeltaText(makeGoal({ expected_value: null, on_track: null }), DAY)).toBeNull();
  });

  it('uses the scaled display unit (minutes shown as hours)', () => {
    const g = makeGoal({ frequency_type: 'daily', target_value: 30, unit: 'minutes', current_value: 600, expected_value: 510 });
    expect(paceDeltaText(g, DAY)).toBe('1.5 hours ahead of pace');
  });
});

describe('projectFinish', () => {
  it('projects the finish date at the current daily rate', () => {
    // 182 pages in 17 days ≈ 10.7/day; 118 left → 12 more days → Nov 29
    const p = projectFinish(makeGoal(), '2026-11-17');
    expect(p).not.toBeNull();
    expect(p!.perDay).toBeCloseTo(10.71, 1);
    expect(p!.finishDate).toBe('2026-11-29');
    expect(p!.onTime).toBe(true);
    expect(p!.done).toBe(false);
  });

  it('reports a late finish and the daily amount still needed', () => {
    const p = projectFinish(makeGoal({ current_value: 60 }), '2026-11-17');
    expect(p!.onTime).toBe(false);
    expect(p!.requiredPerDay).toBeCloseTo(240 / 13, 1);
  });

  it('is done once the target is reached', () => {
    expect(projectFinish(makeGoal({ current_value: 300 }), '2026-11-17')!.done).toBe(true);
  });

  it('is null with nothing logged yet', () => {
    expect(projectFinish(makeGoal({ current_value: 0 }), '2026-11-05')).toBeNull();
  });

  it('projects measurement goals toward the target', () => {
    // moved 3.6 lbs in 17 days; 3.4 left at ~0.21/day → 17 more days → Dec 4, too late
    const p = projectFinish(weight(), '2026-11-17');
    expect(p!.onTime).toBe(false);
  });
});

describe('quickAmounts', () => {
  it('offers half, one and two days of pace for a total goal', () => {
    expect(quickAmounts(makeGoal())).toEqual([5, 10, 20]);
  });

  it('uses the daily target for daily goals', () => {
    expect(quickAmounts(makeGoal({ frequency_type: 'daily', target_value: 30, unit: 'minutes' }))).toEqual([15, 30, 60]);
  });

  it('falls back to 1, 2, 3 for small whole-number targets', () => {
    expect(quickAmounts(makeGoal({ frequency_type: 'weekly', target_value: 3, unit: 'lectures' }))).toEqual([1, 2, 3]);
  });

  it('offers a small step down and up for measurement goals', () => {
    expect(quickAmounts(weight())).toEqual([-0.25, 0.25]);
  });
});

describe('todayLoggedText', () => {
  it('sums today’s entries for accumulation goals', () => {
    const g = makeGoal({
      day_entries: [
        { id: 'e1', value: 6, logged_for: '2026-11-17', note: null, logged_unit: null, logged_value: null },
        { id: 'e2', value: 4, logged_for: '2026-11-17', note: null, logged_unit: null, logged_value: null },
      ],
    });
    expect(todayLoggedText(g, true)).toBe('Today +10 pages');
    expect(todayLoggedText(g, false)).toBe('This day +10 pages');
  });

  it('shows the latest weigh-in for measurement goals', () => {
    const g = weight({
      day_entries: [{ id: 'e1', value: 188.4, logged_for: '2026-11-17', note: null, logged_unit: null, logged_value: null }],
    });
    expect(todayLoggedText(g, true)).toBe('Logged 188.4 lbs today');
  });

  it('says when nothing is logged', () => {
    expect(todayLoggedText(makeGoal(), true)).toBe('Nothing logged today');
    expect(todayLoggedText(makeGoal(), false)).toBe('Nothing logged this day');
  });
});

const unit = (name: string, to_base: number | null, is_main = false, sort_order = 0) => ({
  id: `u-${name}`,
  name,
  to_base,
  is_main,
  sort_order,
});

const QURAN = {
  id: 'c',
  name: 'Quran',
  units: [unit('pages', 1, true, 0), unit('juz', 20, false, 1), unit('hizb', null, false, 2)],
};

describe('goalFigures', () => {
  it('keeps a convertible goal in its own unit', () => {
    const f = goalFigures(makeGoal({ category: QURAN }));
    expect(f).toMatchObject({ unit: 'pages', target: 300, isApprox: false });
    expect(f.current).toBeCloseTo(182);
    expect(f.expected).toBeCloseTo(170);
  });

  it('keeps a convertible goal in its own unit when it is not the main unit', () => {
    const f = goalFigures(makeGoal({ category: QURAN, unit: 'juz', target_value: 15, current_value: 9, expected_value: 8 }));
    expect(f).toMatchObject({ unit: 'juz', target: 15 });
    expect(f.current).toBeCloseTo(9);
  });

  it('shows the exact numbers, not ones rounded in a bigger unit', () => {
    const pages = goalFigures(makeGoal({ category: QURAN, target_value: 333, current_value: 333, expected_value: 111 }));
    expect(pages).toMatchObject({ unit: 'pages', target: 333, current: 333, expected: 111 });

    const FITNESS = { id: 'c2', name: 'Fitness', units: [unit('minutes', 1, true), unit('hours', 60)] };
    const minutes = goalFigures(makeGoal({ category: FITNESS, unit: 'minutes', target_value: 100, current_value: 40, expected_value: 50 }));
    expect(minutes).toMatchObject({ unit: 'minutes', target: 100, current: 40, expected: 50 });
  });

  it('keeps the readable scaling when the category has no conversion', () => {
    const goal = { frequency_type: 'daily' as const, target_value: 30, unit: 'minutes', current_value: 600 };
    const expected = { unit: 'hours', target: 15, isApprox: true };
    expect(goalFigures(makeGoal({ ...goal }))).toMatchObject(expected);
    const noRates = { id: 'c', name: 'Fitness', units: [unit('minutes', 1, true), unit('steps', null)] };
    expect(goalFigures(makeGoal({ ...goal, category: noRates }))).toMatchObject(expected);
  });

  it('says how far ahead in the goal’s unit for convertible goals', () => {
    expect(paceDeltaText(makeGoal({ category: QURAN }), DAY)).toBe('12 pages ahead of pace');
  });
});

describe('progressSeries', () => {
  const e = (logged_for: string, value: number) => ({ logged_for, value });

  it('builds a running total by day for accumulation goals', () => {
    const points = progressSeries(makeGoal(), [e('2026-11-03', 10), e('2026-11-01', 5), e('2026-11-03', 2)], '2026-11-04');
    expect(points).toEqual([
      { day: 0, value: 0 },
      { day: 1, value: 5 },
      { day: 2, value: 5 },
      { day: 3, value: 17 },
      { day: 4, value: 17 },
    ]);
  });

  it('ignores entries after the selected day, and counts earlier ones on the first day', () => {
    const points = progressSeries(makeGoal(), [e('2026-10-31', 50), e('2026-11-02', 4), e('2026-11-05', 9)], '2026-11-03');
    expect(points.map((p) => p.value)).toEqual([0, 50, 54, 54]);
  });

  it('accepts ISO timestamps as dates', () => {
    expect(progressSeries(makeGoal(), [e('2026-11-01T00:00:00.000Z', 3)], '2026-11-01')).toEqual([
      { day: 0, value: 0 },
      { day: 1, value: 3 },
    ]);
  });

  it('carries the latest reading forward for measurement goals, starting at the start value', () => {
    const points = progressSeries(weight(), [e('2026-11-02', 191), e('2026-11-02', 190.5), e('2026-11-04', 189)], '2026-11-05');
    expect(points.map((p) => p.value)).toEqual([192, 192, 190.5, 190.5, 189, 189]);
  });
});
