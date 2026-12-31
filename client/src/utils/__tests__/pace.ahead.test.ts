import { describe, it, expect } from 'vitest';
import { makeGoal, makeWeightGoal, readingEntry } from '../../test/makeGoal';
import { COLORS } from '../../theme/tokens';
import { PACE_COLOR, aheadDayText, paceColor, paceDeltaText } from '../pace';

// 300 pages over the 30 days of November: 10 a day
const pages = (over: Parameters<typeof makeGoal>[0] = {}) =>
  makeGoal({ target_value: 300, unit: 'pages', current_value: 100, expected_value: 200, percentage: 33, on_track: false, ...over });
const logged = (value: number) => ({ id: 'e1', value, logged_for: '2026-11-20', note: null, logged_unit: null, logged_value: null, is_change: false });

describe('the pace of a day ahead', () => {
  it('calls what is short of the plan still to do, not behind', () => {
    expect(paceDeltaText(pages(), '2026-11-20', { future: true })).toBe('100 pages to be on pace');
    expect(paceColor(pages(), '2026-11-20', { future: true })).toBe(COLORS.ink);
    // A day that has come is said as before
    expect(paceDeltaText(pages(), '2026-11-20')).toBe('100 pages behind pace');
    expect(paceColor(pages(), '2026-11-20')).toBe(PACE_COLOR.behind);
  });

  it('keeps the good news', () => {
    const goal = pages({ current_value: 250, on_track: true });
    expect(paceDeltaText(goal, '2026-11-20', { future: true })).toBe('50 pages ahead of pace');
    expect(paceColor(goal, '2026-11-20', { future: true })).toBe(PACE_COLOR.on);
  });
});

describe('aheadDayText', () => {
  it('says what the plan asks of the day', () => {
    expect(aheadDayText(pages(), '2026-11-20')).toBe('Plan for this day: 10 pages');
  });

  it('says what is already logged for it', () => {
    expect(aheadDayText(pages({ day_entries: [logged(4)] }), '2026-11-20')).toBe('Logged ahead: 4 pages (plan 10)');
  });

  it('asks nothing of a goal that is done', () => {
    expect(aheadDayText(pages({ percentage: 100 }), '2026-11-20')).toBeNull();
  });

  it('gives the reading the plan reaches for a goal logged by readings', () => {
    const goal = makeWeightGoal({ recent_entries: [], day_entries: [], expected_value: 178.44 });
    expect(aheadDayText(goal, '2027-01-04')).toBe('Plan: 178.4 pounds');
    expect(aheadDayText({ ...goal, day_entries: [readingEntry(178)] }, '2027-01-04')).toBe('Logged ahead: 178 pounds');
  });
});
