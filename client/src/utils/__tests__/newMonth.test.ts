import { describe, it, expect } from 'vitest';
import { makeGoal as baseGoal } from '../../test/makeGoal';
import type { GoalWithProgress } from '../../types';
import {
  friendlyStep,
  inNewMonthWindow,
  monthResult,
  previousPeriodKey,
  setTheirsLine,
  suggestCarryOver,
} from '../newMonth';

function goal(over: Partial<GoalWithProgress> = {}): GoalWithProgress {
  return baseGoal({
    id: 'g',
    user_id: 'u1',
    category_id: 'c1',
    period_key: '2026-11',
    title: 'Read 300 pages',
    category: { id: 'c1', name: 'Reading', units: [] },
    target_value: 300,
    unit: 'pages',
    frequency_type: 'total',
    goal_type: 'accumulation',
    start_value: null,
    status: 'active',
    status_reason: null,
    status_note: null,
    status_decided_by: null,
    status_decided_at: null,
    current_value: 270,
    expected_value: null,
    percentage: 90,
    on_track: null,
    recent_entries: [],
    day_entries: [],
    day_entry_count: 0,
    like_count: 0,
    liked_by: [],
    ...over,
  });
}

describe('previousPeriodKey', () => {
  it('is the month before, wrapping the year', () => {
    expect(previousPeriodKey('2026-12')).toBe('2026-11');
    expect(previousPeriodKey('2027-01')).toBe('2026-12');
  });
});

describe('inNewMonthWindow', () => {
  it('is days 1 to 7 of the month', () => {
    expect(inNewMonthWindow('2026-12-01')).toBe(true);
    expect(inNewMonthWindow('2026-12-07')).toBe(true);
    expect(inNewMonthWindow('2026-12-08')).toBe(false);
  });
});

describe('friendlyStep', () => {
  it('grows with the amount', () => {
    expect([0.4, 3, 8, 30, 120, 300, 1500, 9000].map(friendlyStep)).toEqual([0.5, 0.5, 1, 5, 10, 25, 50, 100]);
  });
});

describe('suggestCarryOver', () => {
  it('steps a hit goal up about 10%, to a friendly number', () => {
    const s = suggestCarryOver(goal({ target_value: 100, current_value: 100, percentage: 100, title: 'Run 100 miles' }), 'November');
    expect(s).toMatchObject({ target: 110, kind: 'up' });
    expect(s.hint).toBe('Up from 100: you hit it');
  });

  it('rounds the step up to a friendly number', () => {
    expect(suggestCarryOver(goal({ target_value: 300, current_value: 310, percentage: 100 }), 'November').target).toBe(325);
  });

  it('always moves a hit goal up at least one step', () => {
    expect(suggestCarryOver(goal({ target_value: 12, current_value: 12, percentage: 100 }), 'November').target).toBe(15);
    expect(suggestCarryOver(goal({ target_value: 4, current_value: 4, percentage: 100 }), 'November').target).toBe(5);
    expect(suggestCarryOver(goal({ target_value: 4.5, current_value: 5, percentage: 100 }), 'November').target).toBe(5);
  });

  it('steps a missed goal down to about what was achieved, rounded down', () => {
    const s = suggestCarryOver(goal({ target_value: 300, current_value: 270, percentage: 90 }), 'November');
    expect(s).toMatchObject({ target: 250, kind: 'down' });
    expect(s.hint).toBe('Down from 300: a target you can hit');
  });

  it('never goes below half of the old target', () => {
    expect(suggestCarryOver(goal({ target_value: 300, current_value: 20, percentage: 7 }), 'November').target).toBe(150);
  });

  it('goes below the old target even when it was nearly hit', () => {
    expect(suggestCarryOver(goal({ target_value: 300, current_value: 299, percentage: 99.7 }), 'November').target).toBeLessThan(300);
  });

  it('keeps a daily goal the same', () => {
    for (const hit of [true, false]) {
      const s = suggestCarryOver(
        goal({ frequency_type: 'daily', target_value: 2, current_value: hit ? 62 : 10, percentage: hit ? 100 : 16 }),
        'November',
      );
      expect(s).toMatchObject({ target: 2, kind: 'same', hint: 'Same as November' });
    }
  });

  it('keeps a missed measurement goal where it was, and continues a hit one by the same distance', () => {
    const missed = goal({ goal_type: 'measurement', unit: 'lbs', start_value: 200, target_value: 180, current_value: 188, percentage: 60 });
    expect(suggestCarryOver(missed, 'November')).toMatchObject({ target: 180, kind: 'same' });
    const hit = goal({ goal_type: 'measurement', unit: 'lbs', start_value: 200, target_value: 180, current_value: 179, percentage: 100 });
    expect(suggestCarryOver(hit, 'November')).toMatchObject({ target: 159, kind: 'up' });
  });
});

describe('monthResult', () => {
  const hit = (title: string) => goal({ title, percentage: 100, current_value: 300 });
  const miss = (title: string, current: number) => goal({ title, percentage: (current / 300) * 100, current_value: current });

  it('counts the goals that got there and says which came up short', () => {
    const r = monthResult([hit('Running'), miss('Reading', 270), hit('Praying')]);
    expect(r).toMatchObject({ done: 2, total: 3 });
    expect(r.summary).toBe('Running got there, and Reading came up 30 pages short.');
  });

  it('has a summary for a month with every goal hit', () => {
    expect(monthResult([hit('A'), hit('B')]).summary).toBe('Every goal got there. A strong month.');
  });

  it('has a gentle summary for a month with none', () => {
    const r = monthResult([miss('A', 100)]);
    expect(r.done).toBe(0);
    expect(r.summary).toBe('None quite got there. The targets below are ones you can hit.');
  });

  it('uses the goal type when a goal has no title', () => {
    const r = monthResult([hit(''), miss('', 200)]);
    expect(r.summary).toBe('Reading got there, and Reading came up 100 pages short.');
  });
});

describe('setTheirsLine', () => {
  it('names only people who have set theirs', () => {
    expect(setTheirsLine([])).toBeNull();
    expect(setTheirsLine(['Layla'])).toBe('Layla has set theirs.');
    expect(setTheirsLine(['Layla', 'Adam'])).toBe('Layla and Adam have set theirs.');
    expect(setTheirsLine(['Layla', 'Adam', 'Sara'])).toBe('Layla, Adam and Sara have set theirs.');
    expect(setTheirsLine(['Layla', 'Adam', 'Sara', 'Omar', 'Noor'])).toBe('Layla, Adam and 3 others have set theirs.');
  });
});
