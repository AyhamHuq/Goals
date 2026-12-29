import { describe, expect, it } from 'vitest';
import { COLORS } from '../../theme/tokens';
import { makeGoal } from '../../test/makeGoal';
import {
  currentPart, isResting, nextDayText, paceColor, paceDeltaText, paceStatus, paceTickPct, partPct, projectFinish, quickAmounts,
} from '../pace';

// Mondays and Thursdays only; 2026-11-18 is a Wednesday
const schedule = { front_load: 0, weekdays: [1, 4], month_amounts: null, days_off: [], phases: [] };
const resting = makeGoal({ schedule, current_value: 10, expected_value: 170, on_track: false, percentage: 3.33 });

const cut = makeGoal({
  start_date: '2027-01-01',
  end_date: '2027-07-31',
  goal_type: 'measurement',
  unit: 'lbs',
  start_value: 158,
  target_value: 160,
  current_value: 154,
  expected_value: 154.4,
  on_track: true,
  schedule: { front_load: 0, weekdays: null, month_amounts: null, days_off: [], phases: [{ until: '2027-03-31', reading: 150 }] },
});

describe('a rest day', () => {
  it('has no pace to be behind on', () => {
    expect(isResting(resting, '2026-11-18')).toBe(true);
    expect(paceStatus(resting, '2026-11-18')).toBeNull();
    expect(paceDeltaText(resting, '2026-11-18')).toBeNull();
    expect(paceColor(resting, '2026-11-18')).toBe(COLORS.faint);
    expect(paceStatus(resting, '2026-11-19')).toBe('behind');
  });

  it('is not one once the goal is done', () => {
    expect(isResting({ ...resting, percentage: 100 }, '2026-11-18')).toBe(false);
  });

  it('says when the next day is', () => {
    expect(nextDayText(resting, '2026-11-18')).toBe('Next: Thursday');
    const off = { ...resting, schedule: { ...schedule, days_off: [{ from: '2026-11-18', to: '2026-11-27' }] } };
    expect(nextDayText(off, '2026-11-18')).toBe('Next: Nov 30');
    expect(nextDayText(resting, '2026-11-30')).toBeNull();
  });

  it('still suggests the amount of a working day', () => {
    expect(quickAmounts(resting, '2026-11-18')).toEqual(quickAmounts(resting, '2026-11-19'));
    expect(quickAmounts(resting, '2026-11-19')).toEqual([20, 35, 70]);
  });

  it('spreads what is left over the days that are worked on', () => {
    // Worked on: Nov 2, 5, 9, 12, 16, then 19, 23, 26, 30
    const goal = { ...resting, current_value: 60, target_value: 90 };
    const left = projectFinish(goal, '2026-11-18')!;
    expect(left.workDay).toEqual({ made: 60 / 5, required: 30 / 4 });
    expect(projectFinish({ ...goal, schedule: null }, '2026-11-18')!.workDay).toBeNull();
  });
});

describe('a goal with turning points', () => {
  it('measures the bar and the tick within the part of the day', () => {
    const part = currentPart(cut, '2027-02-10')!;
    expect(part).toMatchObject({ index: 0, to: 150, until: '2027-03-31' });
    expect(partPct(part, 154)).toBe(50);
    expect(paceTickPct(cut, '2027-02-10')).toBeCloseTo(45);
    expect(currentPart(cut, '2027-05-01')).toMatchObject({ index: 1, to: 160 });
    expect(currentPart(makeGoal(), '2026-11-18')).toBeNull();
  });
});

describe('a gap too small to show', () => {
  it('counts as on pace, as its text says', () => {
    const time = makeGoal({
      start_date: '2026-12-29', end_date: '2027-05-31', goal_type: 'measurement', unit: 'minutes',
      start_value: 24, target_value: 20, current_value: 24, expected_value: 23.97, on_track: false,
    });
    expect(paceDeltaText(time, '2026-12-29')).toBe('Right on pace');
    expect(paceStatus(time, '2026-12-29')).toBe('on');
    expect(paceStatus({ ...time, expected_value: 23.9 }, '2026-12-29')).toBe('behind');
  });
});
