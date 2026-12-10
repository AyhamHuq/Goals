/*
 * Parity with the client: these cases are ported from client/src/utils/__tests__/pace.test.ts
 * (same fixtures, same expected strings) so the server's pace maths and the dashboard's cannot
 * drift apart. Change one side and this file tells you the other needs it too.
 */
import type { CategoryUnit } from '../../../types';
import {
  buildPaceGoal,
  daysElapsedIn,
  daysInPeriod,
  fmtValue,
  goalFigures,
  monthlyTarget,
  neededToday,
  paceDelta,
  paceDeltaText,
  paceStatus,
  projectFinish,
  quickAmounts,
  requiredPerDay,
  toMainUnit,
  type PaceGoal,
} from '../pace';

function makeGoal(overrides: Partial<PaceGoal> = {}): PaceGoal {
  return {
    periodKey: '2026-11',
    frequencyType: 'total',
    goalType: 'accumulation',
    target: 300,
    startValue: null,
    current: 182,
    expected: 170,
    onTrack: true,
    unit: 'pages',
    ...overrides,
  };
}

const weight = (overrides: Partial<PaceGoal> = {}) =>
  makeGoal({
    goalType: 'measurement',
    unit: 'lbs',
    startValue: 192,
    target: 185,
    current: 188.4,
    expected: 188,
    onTrack: false,
    ...overrides,
  });

describe('paceStatus', () => {
  it('is null when there is no pace for the goal', () => {
    expect(paceStatus(makeGoal({ onTrack: null, expected: null }))).toBeNull();
  });

  it('is "on" when on track', () => {
    expect(paceStatus(makeGoal())).toBe('on');
  });

  it('is "close" when behind but at least 80% of the expected amount', () => {
    expect(paceStatus(makeGoal({ current: 140, expected: 170, onTrack: false }))).toBe('close');
  });

  it('is "behind" below 80% of the expected amount', () => {
    expect(paceStatus(makeGoal({ current: 100, expected: 170, onTrack: false }))).toBe('behind');
  });

  it('measures a measurement goal by the share of the expected change made', () => {
    // expected to have moved 4 lbs (192 -> 188), moved 3.6 (-> 188.4): 90%
    expect(paceStatus(weight())).toBe('close');
    // moved only 1 lb of the expected 4
    expect(paceStatus(weight({ current: 191 }))).toBe('behind');
    expect(paceStatus(weight({ current: 187.5, onTrack: true }))).toBe('on');
  });
});

describe('monthlyTarget', () => {
  it('uses the exact month length for daily goals and whole weeks for weekly ones', () => {
    expect(monthlyTarget(makeGoal({ frequencyType: 'total', target: 300 }))).toBe(300);
    expect(monthlyTarget(makeGoal({ frequencyType: 'daily', target: 30 }))).toBe(900); // November: 30 days
    expect(monthlyTarget(makeGoal({ frequencyType: 'weekly', target: 3 }))).toBe(15); // ceil(30/7) = 5 weeks
    expect(monthlyTarget(makeGoal({ periodKey: '2026-10', frequencyType: 'daily', target: 10 }))).toBe(310);
  });
});

describe('paceDeltaText', () => {
  it('says how far ahead an accumulation goal is', () => {
    expect(paceDeltaText(makeGoal())).toBe('12 pages ahead of pace');
  });

  it('says how far behind it is', () => {
    expect(paceDeltaText(makeGoal({ current: 115, expected: 170, onTrack: false }))).toBe('55 pages behind pace');
  });

  it('has a short form for tight layouts', () => {
    expect(paceDeltaText(makeGoal(), { short: true })).toBe('12 pages ahead');
  });

  it('works in the direction of a measurement goal', () => {
    expect(paceDeltaText(weight())).toBe('0.4 lbs behind pace');
    expect(paceDeltaText(weight({ current: 187, onTrack: true }))).toBe('1 lbs ahead of pace');
  });

  it('reads "Right on pace" when there is no difference', () => {
    expect(paceDeltaText(makeGoal({ current: 170 }))).toBe('Right on pace');
  });

  it('is null when the goal has no pace', () => {
    expect(paceDeltaText(makeGoal({ expected: null, onTrack: null }))).toBeNull();
  });

  it('uses the scaled display unit (minutes shown as hours)', () => {
    const g = makeGoal({ frequencyType: 'daily', target: 30, unit: 'minutes', current: 600, expected: 510 });
    expect(paceDeltaText(g)).toBe('1.5 hours ahead of pace');
  });
});

describe('projectFinish', () => {
  it('projects the finish date at the current daily rate', () => {
    // 182 pages in 17 days = 10.7/day; 118 left -> 12 more days -> Nov 29
    const p = projectFinish(makeGoal(), 17, '2026-11-17');
    expect(p).not.toBeNull();
    expect(p!.perDay).toBeCloseTo(10.71, 1);
    expect(p!.finishDate).toBe('2026-11-29');
    expect(p!.onTime).toBe(true);
    expect(p!.done).toBe(false);
  });

  it('reports a late finish and the daily amount still needed', () => {
    const p = projectFinish(makeGoal({ current: 60 }), 17, '2026-11-17');
    expect(p!.onTime).toBe(false);
    expect(p!.requiredPerDay).toBeCloseTo(240 / 13, 1);
  });

  it('is done once the target is reached', () => {
    expect(projectFinish(makeGoal({ current: 300 }), 17, '2026-11-17')!.done).toBe(true);
  });

  it('is null with nothing logged yet', () => {
    expect(projectFinish(makeGoal({ current: 0 }), 5, '2026-11-05')).toBeNull();
  });

  it('projects measurement goals toward the target', () => {
    // moved 3.6 lbs in 17 days; 3.4 left at ~0.21/day -> 17 more days -> Dec 4, too late
    const p = projectFinish(weight(), 17, '2026-11-17');
    expect(p!.onTime).toBe(false);
  });
});

describe('quickAmounts', () => {
  it('offers half, one and two days of pace for a total goal', () => {
    expect(quickAmounts(makeGoal())).toEqual([5, 10, 20]);
  });

  it('uses the daily target for daily goals', () => {
    expect(quickAmounts(makeGoal({ frequencyType: 'daily', target: 30, unit: 'minutes' }))).toEqual([15, 30, 60]);
  });

  it('falls back to 1, 2, 3 for small whole-number targets', () => {
    expect(quickAmounts(makeGoal({ frequencyType: 'weekly', target: 3, unit: 'lectures' }))).toEqual([1, 2, 3]);
  });

  it('offers a small step down and up for measurement goals', () => {
    expect(quickAmounts(weight())).toEqual([-0.25, 0.25]);
  });
});

const unit = (name: string, to_base: number | null, is_main = false, sort_order = 0): CategoryUnit => ({
  id: `u-${name}`,
  name,
  to_base,
  is_main,
  sort_order,
});

const QURAN = [unit('pages', 1, true, 0), unit('juz', 20, false, 1), unit('hizb', null, false, 2)];

describe('goalFigures', () => {
  it('keeps a convertible goal in its own unit', () => {
    const f = goalFigures(makeGoal({ units: QURAN }));
    expect(f).toMatchObject({ unit: 'pages', monthlyTarget: 300, isApprox: false });
    expect(f.current).toBeCloseTo(182);
    expect(f.expected).toBeCloseTo(170);
  });

  it('keeps a convertible goal in its own unit when it is not the main unit', () => {
    const f = goalFigures(makeGoal({ units: QURAN, unit: 'juz', target: 15, current: 9, expected: 8 }));
    expect(f).toMatchObject({ unit: 'juz', monthlyTarget: 15 });
    expect(f.current).toBeCloseTo(9);
  });

  it('keeps the readable scaling when the category has no conversion', () => {
    const goal = { frequencyType: 'daily' as const, target: 30, unit: 'minutes', current: 600 };
    const expected = { unit: 'hours', monthlyTarget: 15, isApprox: true };
    expect(goalFigures(makeGoal({ ...goal }))).toMatchObject(expected);
    const noRates = [unit('minutes', 1, true), unit('steps', null)];
    expect(goalFigures(makeGoal({ ...goal, units: noRates }))).toMatchObject(expected);
  });

  it('says how far ahead in the goal unit for convertible goals', () => {
    expect(paceDeltaText(makeGoal({ units: QURAN }))).toBe('12 pages ahead of pace');
  });
});

// ── Server-only helpers ──────────────────────────────────────────────────────

describe('fmtValue', () => {
  it('is whole when whole, one decimal otherwise', () => {
    expect(fmtValue(12)).toBe('12');
    expect(fmtValue(2.25)).toBe('2.3');
    expect(fmtValue(0.4)).toBe('0.4');
  });
});

describe('daysInPeriod / daysElapsedIn', () => {
  it('counts the month and the days elapsed including today, clamped to the month', () => {
    expect(daysInPeriod('2026-11')).toBe(30);
    expect(daysInPeriod('2028-02')).toBe(29);
    expect(daysElapsedIn('2026-11', '2026-11-17')).toBe(17);
    expect(daysElapsedIn('2026-11', '2026-11-01')).toBe(1);
    expect(daysElapsedIn('2026-11', '2026-12-05')).toBe(30);
    expect(daysElapsedIn('2026-11', '2026-10-30')).toBe(1);
  });
});

describe('paceDelta', () => {
  it('is positive ahead and negative behind, in the goal unit', () => {
    expect(paceDelta(makeGoal())).toBe(12);
    expect(paceDelta(makeGoal({ current: 115 }))).toBe(-55);
  });

  it('follows the direction of a measurement goal', () => {
    expect(paceDelta(weight())).toBeCloseTo(-0.4);
    expect(paceDelta(weight({ current: 187 }))).toBeCloseTo(1);
  });

  it('is null without a pace', () => {
    expect(paceDelta(makeGoal({ expected: null, onTrack: null }))).toBeNull();
  });
});

describe('neededToday', () => {
  it('is 0 on pace or ahead', () => {
    expect(neededToday(makeGoal())).toBe(0);
    expect(neededToday(makeGoal({ current: 170 }))).toBe(0);
  });

  it('is the gap to pace, rounded up so it never under-promises', () => {
    expect(neededToday(makeGoal({ current: 115, onTrack: false }))).toBe(55);
    expect(neededToday(makeGoal({ current: 169.2, onTrack: false }))).toBe(0.8);
    expect(neededToday(makeGoal({ current: 168.5, onTrack: false }))).toBe(2); // 1.5 -> 2
    expect(neededToday(weight())).toBe(0.4);
  });

  it('is 0 without a pace', () => {
    expect(neededToday(makeGoal({ expected: null, onTrack: null }))).toBe(0);
  });
});

describe('requiredPerDay', () => {
  it('spreads what is left over the days left, today included', () => {
    // 118 left, Nov 17 to Nov 30 is 14 days
    expect(requiredPerDay(makeGoal(), '2026-11-17')).toBeCloseTo(118 / 14);
  });

  it('is the whole target over the whole month on day 1', () => {
    expect(requiredPerDay(makeGoal({ current: 0 }), '2026-11-01')).toBe(10);
  });

  it('is 0 once done, and works for measurement goals', () => {
    expect(requiredPerDay(makeGoal({ current: 300 }), '2026-11-17')).toBe(0);
    expect(requiredPerDay(weight(), '2026-11-17')).toBeCloseTo(3.4 / 14);
  });
});

describe('buildPaceGoal', () => {
  it('uses calcProgress so the numbers match the dashboard', () => {
    // Nov 17 is day 17 of 30: a total goal of 300 expects 170
    const g = buildPaceGoal(
      { periodKey: '2026-11', frequencyType: 'total', goalType: 'accumulation', target: 300, startValue: null, current: 182, unit: 'pages' },
      '2026-11-17',
    );
    expect(g.expected).toBeCloseTo(170);
    expect(g.onTrack).toBe(true);
    expect(g.percentage).toBeCloseTo(60.67, 1);
  });

  it('paces daily goals by days elapsed', () => {
    const g = buildPaceGoal(
      { periodKey: '2026-11', frequencyType: 'daily', target: 30, goalType: 'accumulation', startValue: null, current: 480, unit: 'minutes' },
      '2026-11-17',
    );
    expect(g.expected).toBe(510);
    expect(g.onTrack).toBe(false);
  });

  it('paces measurement goals from the start value', () => {
    const g = buildPaceGoal(
      { periodKey: '2026-11', frequencyType: 'total', goalType: 'measurement', target: 185, startValue: 192, current: 188.4, unit: 'lbs' },
      '2026-11-17',
    );
    expect(g.expected).toBeCloseTo(188.03, 1);
    expect(g.onTrack).toBe(false);
  });
});

describe('toMainUnit', () => {
  const units: CategoryUnit[] = [
    { id: 'u1', name: 'pages', to_base: 1, is_main: true, sort_order: 0 },
    { id: 'u2', name: 'chapters', to_base: 20, is_main: false, sort_order: 1 },
    { id: 'u3', name: 'books', to_base: null, is_main: false, sort_order: 2 },
  ];

  it('multiplies by the unit rate', () => {
    expect(toMainUnit(3, 'chapters', units)).toBe(60);
    expect(toMainUnit(12, 'pages', units)).toBe(12);
  });

  it('matches the unit name case-insensitively', () => {
    expect(toMainUnit(2, 'Chapters', units)).toBe(40);
  });

  it('is null for a unit without a rate, instead of passing the value through', () => {
    expect(toMainUnit(2, 'books', units)).toBeNull();
  });

  it('is null for a unit the type does not have, or no units at all', () => {
    expect(toMainUnit(2, 'laps', units)).toBeNull();
    expect(toMainUnit(2, 'pages', null)).toBeNull();
    expect(toMainUnit(2, 'pages', undefined)).toBeNull();
  });
});
