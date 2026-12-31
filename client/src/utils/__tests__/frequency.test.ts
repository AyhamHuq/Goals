import { describe, it, expect } from 'vitest';
import {
  formatPercentage,
  fmtValue,
  getMonthlyTotal,
  getMonthlyLabel,
  getMonthlyDisplay,
} from '../frequency';
import { makeGoal as baseGoal } from '../../test/makeGoal';
import type { GoalWithProgress } from '../../types';

function makeGoal(overrides: Partial<GoalWithProgress> = {}): GoalWithProgress {
  return baseGoal({
    id: 'test-id',
    title: 'Test Goal',
    category: null,
    target_value: 10,
    unit: 'books',
    frequency_type: 'total',
    goal_type: 'accumulation',
    start_value: null,
    current_value: 0,
    expected_value: null,
    percentage: 0,
    on_track: null,
    recent_entries: [],
    ...overrides,
  });
}

// ── formatPercentage ────────────────────────────────────────────────────────

describe('formatPercentage', () => {
  it('formats a normal percentage', () => {
    expect(formatPercentage(33.3)).toBe('33%');
  });

  it('rounds to nearest integer', () => {
    expect(formatPercentage(66.6)).toBe('67%');
  });

  it('caps at 100% when value exceeds 100', () => {
    expect(formatPercentage(105)).toBe('100%');
    expect(formatPercentage(250)).toBe('100%');
  });

  it('returns 0% for zero', () => {
    expect(formatPercentage(0)).toBe('0%');
  });

  it('rounds up to 100% at boundary', () => {
    expect(formatPercentage(99.6)).toBe('100%');
  });

  it('handles exactly 100%', () => {
    expect(formatPercentage(100)).toBe('100%');
  });
});

// ── fmtValue ────────────────────────────────────────────────────────────────

describe('fmtValue', () => {
  it('returns integer as string with no decimal', () => {
    expect(fmtValue(5)).toBe('5');
    expect(fmtValue(0)).toBe('0');
    expect(fmtValue(100)).toBe('100');
  });

  it('returns one decimal for small non-integers', () => {
    expect(fmtValue(5.5)).toBe('5.5');
    expect(fmtValue(2.3)).toBe('2.3');
  });

  it('returns one decimal for values >= 10 with decimals', () => {
    expect(fmtValue(10.7)).toBe('10.7');
    expect(fmtValue(15.4)).toBe('15.4');
    expect(fmtValue(185.5)).toBe('185.5');
  });

  it('handles negative values', () => {
    expect(fmtValue(-5)).toBe('-5');
  });
});

// ── getMonthlyTotal ─────────────────────────────────────────────────────────

describe('getMonthlyTotal', () => {
  it('multiplies by 30 for daily goals', () => {
    expect(getMonthlyTotal('daily', 2)).toBe(60);
    expect(getMonthlyTotal('daily', 0.5)).toBe(15);
  });

  it('multiplies by 5 (ceil(30/7)) for weekly goals', () => {
    expect(getMonthlyTotal('weekly', 3)).toBe(15);
    expect(getMonthlyTotal('weekly', 2)).toBe(10);
  });

  it('returns target unchanged for total goals', () => {
    expect(getMonthlyTotal('total', 10)).toBe(10);
    expect(getMonthlyTotal('total', 4)).toBe(4);
  });
});

// ── getMonthlyLabel ─────────────────────────────────────────────────────────

describe('getMonthlyLabel', () => {
  it('shows Target label for measurement goals', () => {
    const goal = makeGoal({ goal_type: 'measurement', target_value: 75, unit: 'kg' });
    expect(getMonthlyLabel(goal)).toBe('Target: 75 kg');
  });

  it('shows monthly total with ~ for daily goals', () => {
    const goal = makeGoal({ frequency_type: 'daily', target_value: 2, unit: 'km' });
    // daily: 2 * 30 = 60, isApprox = true → ~60 km/month
    expect(getMonthlyLabel(goal)).toBe('~60 km/month');
  });

  it('shows monthly total with ~ for weekly goals', () => {
    const goal = makeGoal({ frequency_type: 'weekly', target_value: 3, unit: 'workouts' });
    // weekly: 3 * 5 = 15, isApprox = true → ~15 workouts/month
    expect(getMonthlyLabel(goal)).toBe('~15 workouts/month');
  });

  it('shows monthly total without ~ for total goals', () => {
    const goal = makeGoal({ frequency_type: 'total', target_value: 4, unit: 'books' });
    expect(getMonthlyLabel(goal)).toBe('4 books/month');
  });

  it('says what each day or week asks for over own dates, and until when', () => {
    const dates = { start_date: '2027-02-08', end_date: '2027-03-09' };
    expect(getMonthlyLabel(makeGoal({ ...dates, frequency_type: 'daily', target_value: 10, unit: 'pages' }))).toBe('10 pages a day until Mar 9');
    expect(getMonthlyLabel(makeGoal({ ...dates, frequency_type: 'weekly', target_value: 90, unit: 'minutes' }))).toBe('90 minutes a week until Mar 9');
  });

  describe('with units that convert to each other', () => {
    const unit = (name: string, to_base: number, is_main = false) => ({ id: `u-${name}`, name, to_base, is_main, sort_order: 0 });
    const READING = { id: 'c1', name: 'Reading', units: [unit('pages', 1, true), unit('chapters', 15), unit('audiobook hours', 30)] };
    const FITNESS = { id: 'c2', name: 'Fitness', units: [unit('minutes', 1, true), unit('hours', 60)] };

    it('names the goal in the unit it was made in, not in the biggest one', () => {
      expect(getMonthlyLabel(makeGoal({ category: READING, target_value: 300, unit: 'pages' }))).toBe('300 pages/month');
      expect(getMonthlyLabel(makeGoal({ category: READING, target_value: 10, unit: 'pages', frequency_type: 'daily' }))).toBe('~300 pages/month');
      expect(getMonthlyLabel(makeGoal({ category: READING, target_value: 20, unit: 'chapters' }))).toBe('20 chapters/month');
      const dates = { start_date: '2027-02-08', end_date: '2027-05-09' };
      expect(getMonthlyLabel(makeGoal({ ...dates, category: READING, target_value: 900, unit: 'pages' }))).toBe('900 pages by May 9');
    });

    it('still reads many minutes as hours', () => {
      expect(getMonthlyLabel(makeGoal({ category: FITNESS, target_value: 600, unit: 'minutes' }))).toBe('10 hours/month');
      expect(getMonthlyLabel(makeGoal({ category: FITNESS, target_value: 45, unit: 'minutes' }))).toBe('45 minutes/month');
    });
  });
});

// ── getMonthlyDisplay ───────────────────────────────────────────────────────

describe('getMonthlyDisplay', () => {
  it('passes measurement goal through unchanged', () => {
    const goal = makeGoal({
      goal_type: 'measurement',
      target_value: 75,
      current_value: 82,
      expected_value: 85,
      unit: 'kg',
    });
    const display = getMonthlyDisplay(goal);
    expect(display.target).toBe(75);
    expect(display.current).toBe(82);
    expect(display.expected).toBe(85);
    expect(display.unit).toBe('kg');
    expect(display.isApprox).toBe(false);
  });

  it('scales daily minutes to hours when monthly total >= 60', () => {
    // daily 30 mins → monthly = 900 mins → scaled to 15 hours (900/60)
    const goal = makeGoal({
      frequency_type: 'daily',
      target_value: 30,
      unit: 'minutes',
      current_value: 450, // raw minutes
      expected_value: null,
    });
    const display = getMonthlyDisplay(goal);
    expect(display.unit).toBe('hours');
    expect(display.target).toBe(15); // 900 / 60 = 15 hours
    expect(display.current).toBe(7.5); // 450 * (15/900) = 7.5 hours
    expect(display.isApprox).toBe(true);
  });

  it('shows whole hours for an amount a week over own dates', () => {
    // 300 minutes a week for 30 days: 1285.7 minutes, 21.4 hours
    const goal = makeGoal({ start_date: '2027-02-08', end_date: '2027-03-09', frequency_type: 'weekly', target_value: 300, unit: 'minutes' });
    expect(getMonthlyDisplay(goal)).toMatchObject({ unit: 'hours', target: 21, isApprox: true });
  });

  it('does not scale minutes when monthly total < 60', () => {
    // daily 1 min → monthly = 30 mins → no scaling
    const goal = makeGoal({
      frequency_type: 'daily',
      target_value: 1,
      unit: 'minutes',
      current_value: 10,
    });
    const display = getMonthlyDisplay(goal);
    expect(display.unit).toBe('minutes');
    expect(display.target).toBe(30);
  });

  it('sets isApprox true for daily and weekly, false for total', () => {
    expect(getMonthlyDisplay(makeGoal({ frequency_type: 'daily' })).isApprox).toBe(true);
    expect(getMonthlyDisplay(makeGoal({ frequency_type: 'weekly' })).isApprox).toBe(true);
    expect(getMonthlyDisplay(makeGoal({ frequency_type: 'total' })).isApprox).toBe(false);
  });

  it('scales expected_value when unit is converted', () => {
    const goal = makeGoal({
      frequency_type: 'daily',
      target_value: 30,
      unit: 'minutes',
      current_value: 0,
      expected_value: 300, // 300 raw minutes
    });
    const display = getMonthlyDisplay(goal);
    // scale = 15/900 = 1/60; 300 * (1/60) = 5 hours
    expect(display.expected).toBeCloseTo(5);
  });

  it('passes expected_value=null through', () => {
    const goal = makeGoal({ expected_value: null });
    expect(getMonthlyDisplay(goal).expected).toBeNull();
  });

  describe('with the category units', () => {
    const unit = (name: string, to_base: number | null, is_main = false, sort_order = 0) => ({
      id: `u-${name}`, name, to_base, is_main, sort_order,
    });
    const FITNESS = {
      id: 'c1',
      name: 'Fitness',
      units: [unit('minutes', 1, true, 0), unit('hours', 60, false, 1), unit('steps', null, false, 2)],
    };

    it('scales minutes to hours', () => {
      const goal = makeGoal({
        category: FITNESS, frequency_type: 'daily', target_value: 30, unit: 'minutes', current_value: 450, expected_value: 300,
      });
      const display = getMonthlyDisplay(goal);
      expect(display).toMatchObject({ unit: 'hours', target: 15, current: 7.5 });
      expect(display.expected).toBeCloseTo(5);
    });

    it('keeps the unit when the total is below one of the next unit', () => {
      const goal = makeGoal({ category: FITNESS, frequency_type: 'daily', target_value: 1, unit: 'minutes' });
      expect(getMonthlyDisplay(goal)).toMatchObject({ unit: 'minutes', target: 30 });
    });

    it('keeps a target below one in its own unit', () => {
      const goal = makeGoal({ category: FITNESS, target_value: 0.5, unit: 'hours', current_value: 0.25 });
      expect(getMonthlyDisplay(goal)).toMatchObject({ unit: 'hours', target: 0.5, current: 0.25 });
    });

    it('does not scale a unit that has no rate', () => {
      const goal = makeGoal({ category: FITNESS, frequency_type: 'daily', target_value: 8000, unit: 'steps' });
      expect(getMonthlyDisplay(goal)).toMatchObject({ unit: 'steps', target: 240000 });
    });

    it('falls back to minutes to hours when the category has no rates for minutes', () => {
      const goal = makeGoal({
        category: { id: 'c2', name: 'Learning', units: [unit('minutes', null, true)] },
        frequency_type: 'daily', target_value: 30, unit: 'minutes',
      });
      // Not "converted": the fallback still reads 900 minutes as 15 hours
      expect(getMonthlyDisplay(goal)).toMatchObject({ unit: 'hours', target: 15 });
    });
  });
});
