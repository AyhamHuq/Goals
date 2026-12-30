/*
 * Parity with the client: these cases are ported from client/src/utils/__tests__/pace.test.ts
 * (same fixtures, same expected strings) so the server's pace maths and the dashboard's cannot
 * drift apart. Change one side and this file tells you the other needs it too.
 */
import type { CategoryUnit } from '../../../types';
import {
  buildPaceGoal,
  fmtValue,
  goalFigures,
  neededToday,
  paceDelta,
  paceDeltaText,
  paceStatus,
  projectFinish,
  quickAmounts,
  requiredPerDay,
  toMainUnit,
  type PaceGoal,
  type PaceGoalInput,
} from '../pace';

function makeGoal(overrides: Partial<PaceGoal> = {}): PaceGoal {
  return {
    start_date: '2026-11-01',
    end_date: '2026-11-30',
    day: '2026-11-17',
    schedule: null,
    frequency_type: 'total',
    goal_type: 'accumulation',
    target_value: 300,
    start_value: null,
    current: 182,
    expected: 170,
    onTrack: true,
    unit: 'pages',
    ...overrides,
  };
}

const weight = (overrides: Partial<PaceGoal> = {}) =>
  makeGoal({
    goal_type: 'measurement',
    unit: 'lbs',
    start_value: 192,
    target_value: 185,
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
    const g = makeGoal({ frequency_type: 'daily', target_value: 30, unit: 'minutes', current: 600, expected: 510 });
    expect(paceDeltaText(g)).toBe('1.5 hours ahead of pace');
  });
});

describe('projectFinish', () => {
  it('projects the finish date at the current daily rate', () => {
    // 182 pages in 17 days = 10.7/day; 118 left -> 12 more days -> Nov 29
    const p = projectFinish(makeGoal());
    expect(p).not.toBeNull();
    expect(p!.perDay).toBeCloseTo(10.71, 1);
    expect(p!.finishDate).toBe('2026-11-29');
    expect(p!.onTime).toBe(true);
    expect(p!.done).toBe(false);
  });

  it('reports a late finish and the daily amount still needed', () => {
    const p = projectFinish(makeGoal({ current: 60 }));
    expect(p!.onTime).toBe(false);
    expect(p!.requiredPerDay).toBeCloseTo(240 / 13, 1);
  });

  it('is done once the target is reached', () => {
    expect(projectFinish(makeGoal({ current: 300 }))!.done).toBe(true);
  });

  it('is null with nothing logged yet', () => {
    expect(projectFinish(makeGoal({ current: 0, day: '2026-11-05' }))).toBeNull();
  });

  it('projects measurement goals toward the target', () => {
    // moved 3.6 lbs in 17 days; 3.4 left at ~0.21/day -> 17 more days -> Dec 4, too late
    const p = projectFinish(weight());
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
    const f = goalFigures(makeGoal({ units: QURAN, unit: 'juz', target_value: 15, current: 9, expected: 8 }));
    expect(f).toMatchObject({ unit: 'juz', monthlyTarget: 15 });
    expect(f.current).toBeCloseTo(9);
  });

  it('keeps the readable scaling when the category has no conversion', () => {
    const goal = { frequency_type: 'daily' as const, target_value: 30, unit: 'minutes', current: 600 };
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

describe('a scheduled goal', () => {
  // Mondays only: Nov 2, 9, 16, 23 and 30 of 2026
  const mondays = { front_load: 0, weekdays: [1], month_amounts: null, days_off: [], phases: [] };

  it('offers quick amounts from the planned amount of the day, the next working one on a rest day', () => {
    expect(quickAmounts(makeGoal({ schedule: mondays, day: '2026-11-16' }))).toEqual([30, 60, 120]);
    expect(quickAmounts(makeGoal({ schedule: mondays, day: '2026-11-17' }))).toEqual([30, 60, 120]);
  });

  it('spreads what is left over the working days left', () => {
    expect(requiredPerDay(makeGoal({ schedule: mondays, current: 100, day: '2026-11-17' }))).toBe(100);
  });
});

describe('requiredPerDay', () => {
  it('spreads what is left over the days left, today included', () => {
    // 118 left, Nov 17 to Nov 30 is 14 days
    expect(requiredPerDay(makeGoal())).toBeCloseTo(118 / 14);
  });

  it('is the whole target over the whole month on day 1', () => {
    expect(requiredPerDay(makeGoal({ current: 0, day: '2026-11-01' }))).toBe(10);
  });

  it('is 0 once done, and works for measurement goals', () => {
    expect(requiredPerDay(makeGoal({ current: 300 }))).toBe(0);
    expect(requiredPerDay(weight())).toBeCloseTo(3.4 / 14);
  });
});

describe('buildPaceGoal', () => {
  const input = (over: Partial<PaceGoal> = {}) => {
    const rest: Partial<PaceGoal> = makeGoal(over);
    delete rest.day;
    delete rest.expected;
    delete rest.onTrack;
    return rest as PaceGoalInput;
  };

  it('uses the plan so the numbers match the dashboard', () => {
    // Nov 17 is day 17 of 30: a total goal of 300 expects 170
    const g = buildPaceGoal(input(), '2026-11-17');
    expect(g.day).toBe('2026-11-17');
    expect(g.expected).toBeCloseTo(170);
    expect(g.onTrack).toBe(true);
    expect(g.percentage).toBeCloseTo(60.67, 1);
  });

  it('paces daily goals by days elapsed', () => {
    const g = buildPaceGoal(input({ frequency_type: 'daily', target_value: 30, current: 480 }), '2026-11-17');
    expect(g.expected).toBe(510);
    expect(g.onTrack).toBe(false);
  });

  it('paces measurement goals from the start value', () => {
    const g = buildPaceGoal(
      input({ goal_type: 'measurement', target_value: 185, start_value: 192, current: 188.4 }),
      '2026-11-17',
    );
    expect(g.expected).toBeCloseTo(188.03, 1);
    expect(g.onTrack).toBe(false);
  });
});

// ── Goals with their own dates ───────────────────────────────────────────────

describe('a goal that runs longer than a month', () => {
  // 90 days, 900 pages: 10 a day. Feb 9 is day 40.
  const long = (over: Partial<PaceGoal> = {}) =>
    makeGoal({
      start_date: '2027-01-01',
      end_date: '2027-03-31',
      day: '2027-02-09',
      target_value: 900,
      current: 300,
      expected: 400,
      onTrack: false,
      ...over,
    });

  it('spreads what is left over the days until it ends', () => {
    expect(requiredPerDay(long())).toBeCloseTo(600 / 51);
    expect(projectFinish(long())!.onTime).toBe(false);
  });

  it('offers amounts for a day of the whole goal', () => {
    expect(quickAmounts(long())).toEqual([5, 10, 20]);
  });

  it('shows the whole target of a daily goal, not a month of it', () => {
    expect(goalFigures(long({ frequency_type: 'daily', target_value: 2 })).monthlyTarget).toBe(180);
  });

  it('leaves rest days out of the days left', () => {
    // Only Mondays, Wednesdays and Fridays from Feb 9 to Mar 31
    const g = long({ schedule: { front_load: 0, weekdays: [1, 3, 5], month_amounts: null, days_off: [], phases: [] } });
    expect(requiredPerDay(g)).toBeCloseTo(600 / 22);
  });
});

describe('a cut, then a bulk', () => {
  // 158 down to 150 by Jan 31, then up to 160 by Mar 31
  const phased = (day: string, current: number, expected: number) =>
    weight({
      start_date: '2027-01-01',
      end_date: '2027-03-31',
      day,
      start_value: 158,
      target_value: 160,
      current,
      expected,
      schedule: {
        front_load: 0,
        weekdays: null,
        month_amounts: null,
        days_off: [],
        phases: [{ until: '2027-01-31', reading: 150 }],
      },
    });

  it('counts a lower reading as ahead while cutting and a higher one while bulking', () => {
    expect(paceDelta(phased('2027-01-16', 153, 154))).toBeCloseTo(1);
    expect(paceDelta(phased('2027-02-15', 153, 152))).toBeCloseTo(1);
  });

  it('asks for what is left of the current phase', () => {
    // 3 lbs to 150 over Jan 16..31
    expect(requiredPerDay(phased('2027-01-16', 153, 154))).toBeCloseTo(3 / 16);
    expect(quickAmounts(phased('2027-01-16', 153, 154))).toEqual([-0.25, 0.25]);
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
