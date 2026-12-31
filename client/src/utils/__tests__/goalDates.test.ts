import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { makeGoal } from '../../test/makeGoal';
import { formatLongDate, formatShortDate } from '../dates';
import { getMonthlyDisplay, getMonthlyLabel } from '../frequency';
import { canLogOn, isCarryable, monthPercentage, monthStats } from '../goalMonth';
import { paceDeltaText, paceStatus, paceTickPct, progressSeries, projectFinish, quickAmounts } from '../pace';
import { buildPlan } from '../welcomeBack';
import { monthResult } from '../newMonth';

// 600 pages over the 90 days of Jan 1 to Mar 31, 2027
const long = (over: Parameters<typeof makeGoal>[0] = {}) =>
  makeGoal({ start_date: '2027-01-01', end_date: '2027-03-31', target_value: 600, current_value: 354, expected_value: 348, ...over });
const entry = (logged_for: string, value: number) => ({ logged_for, value });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2027, 1, 10, 12));
});
afterEach(() => vi.useRealTimers());

describe('goal date wording', () => {
  it('adds the year only when it would not be clear', () => {
    expect(formatShortDate('2027-03-31')).toBe('Mar 31');
    expect(formatShortDate('2028-03-31')).toBe('Mar 31, 2028');
    expect(formatLongDate('2027-01-31')).toBe('January 31');
    expect(formatLongDate('2026-12-31')).toBe('December 31');
    expect(formatLongDate('2028-02-09')).toBe('February 9');
    expect(formatLongDate('2026-07-31')).toBe('July 31, 2026');
  });
});

describe('labels for longer goals', () => {
  it('names the whole target and the end date', () => {
    expect(getMonthlyLabel(long())).toBe('600 pages by Mar 31');
    expect(getMonthlyLabel(long({ goal_type: 'measurement', unit: 'lbs', target_value: 150, start_value: 158 }))).toBe(
      'Target: 150 lbs by Mar 31',
    );
  });

  it('counts exact days for a daily goal, rounded to whole numbers for a weekly one', () => {
    const daily = long({ frequency_type: 'daily', target_value: 2 });
    expect(getMonthlyDisplay(daily)).toMatchObject({ target: 180, isApprox: true });
    const weekly = long({ frequency_type: 'weekly', target_value: 15, unit: 'miles', end_date: '2027-05-31' });
    // 151 days is 21.6 weeks
    expect(getMonthlyDisplay(weekly)).toMatchObject({ target: 324, isApprox: true });
    expect(getMonthlyLabel(weekly)).toBe('15 miles a week until May 31');
  });

  it('keeps the month wording for a one-month goal', () => {
    expect(getMonthlyLabel(makeGoal({ frequency_type: 'daily', target_value: 30, unit: 'minutes' }))).toBe('~15 hours/month');
  });
});

describe('pace over the goal dates', () => {
  it('places the tick against the whole target', () => {
    expect(paceTickPct(long(), '2027-02-10')).toBeCloseTo(58, 0);
  });

  it('follows the phase for direction and distance', () => {
    const cutThenBulk = long({
      goal_type: 'measurement',
      unit: 'lbs',
      start_value: 158,
      target_value: 160,
      end_date: '2027-07-31',
      current_value: 156,
      expected_value: 155,
      on_track: true,
      schedule: { front_load: 0, weekdays: null, month_amounts: null, days_off: [], phases: [{ until: '2027-03-31', reading: 150 }] },
    });
    // Falling in February: 156 against 155 is a pound behind
    expect(paceDeltaText(cutThenBulk, '2027-02-10')).toBe('1 lbs behind pace');
    expect(paceStatus({ ...cutThenBulk, on_track: false }, '2027-02-10')).toBe('behind');
    // Rising in May: the same numbers are a pound ahead
    expect(paceDeltaText(cutThenBulk, '2027-05-10')).toBe('1 lbs ahead of pace');
    // 3 of the 8 lbs of the part it is in, which is what the card's bar shows
    expect(paceTickPct(cutThenBulk, '2027-02-10')).toBeCloseTo((3 / 8) * 100, 1);
  });

  it('projects to the goal end, not the month end', () => {
    const p = projectFinish(long({ current_value: 354 }), '2027-02-10');
    expect(p).toMatchObject({ onTime: true, done: false });
    expect(p!.requiredPerDay).toBeCloseTo(246 / 49, 5);
  });

  it('has no projection before the goal starts', () => {
    expect(projectFinish(long({ current_value: 0 }), '2026-12-20')).toBeNull();
  });

  it('suggests amounts from the whole length', () => {
    expect(quickAmounts(long())).toEqual([4, 7, 15]);
  });

  it('draws the line from the start date, counting earlier entries on the first day', () => {
    const points = progressSeries(long(), [entry('2026-12-31', 3), entry('2027-01-02', 4), entry('2027-02-01', 5)], '2027-02-02');
    expect(points).toHaveLength(34);
    expect(points[1]).toEqual({ day: 1, value: 3 });
    expect(points[2]).toEqual({ day: 2, value: 7 });
    expect(points[32]).toEqual({ day: 32, value: 12 });
  });

  it('stops at the end date and is empty of days before the start', () => {
    const oneDay = long({ start_date: '2027-02-10', end_date: '2027-02-10' });
    expect(progressSeries(oneDay, [], '2027-02-15')).toEqual([{ day: 0, value: 0 }, { day: 1, value: 0 }]);
    expect(progressSeries(long(), [], '2026-12-20')).toEqual([{ day: 0, value: 0 }]);
  });
});

describe('the month rule', () => {
  const share = long({ percentage: 59, month: { planned: 187, done: 73, percentage: 39 } });

  it('uses the month share when there is one', () => {
    expect(monthPercentage(share)).toBe(39);
    expect(monthPercentage(makeGoal({ percentage: 61 }))).toBe(61);
  });

  it('leaves out goals with nothing planned that month', () => {
    const none = long({ month: { planned: 0, done: 0, percentage: null } });
    expect(monthStats([share, none, makeGoal({ percentage: 120 })])).toEqual({ total: 2, completed: 1, avg: 70 });
    expect(monthStats([none])).toEqual({ total: 0, completed: 0, avg: 0 });
  });

  it('judges last month by one-month goals', () => {
    expect(monthResult([makeGoal({ percentage: 100 })])).toMatchObject({ done: 1, total: 1 });
  });
});

describe('what can be logged and carried over', () => {
  it('allows any day inside the dates, ones ahead too', () => {
    expect(canLogOn(long(), '2027-02-10')).toBe(true);
    expect(canLogOn(long(), '2027-02-11')).toBe(true);
    expect(canLogOn(long(), '2026-12-31')).toBe(false);
    expect(canLogOn(long(), '2027-04-01')).toBe(false);
    expect(canLogOn(long({ end_date: '2027-02-01' }), '2027-02-02')).toBe(false);
    expect(canLogOn(long({ status: 'pending' }), '2027-02-10')).toBe(false);
  });

  it('carries over one-month goals that are not on a season', () => {
    expect(isCarryable(makeGoal())).toBe(true);
    expect(isCarryable(long())).toBe(false);
    expect(isCarryable(makeGoal({ season: { id: 's', name: 'Ramadan' } }))).toBe(false);
  });
});

describe('welcome back with a longer goal', () => {
  it('plans over the days the goal has left', () => {
    const [row] = buildPlan([long({ current_value: 354 })], '2027-02-10');
    // 246 pages over 49 days
    expect(row).toMatchObject({ kind: 'reachable', was: '6.7 pages a day', now: '5.1 pages a day' });
    expect(row.note).toBe('Still reachable. Runs to March 31.');
  });

  it('skips goals that are not running', () => {
    expect(buildPlan([long({ end_date: '2027-02-01' })], '2027-02-10')).toEqual([]);
  });
});
