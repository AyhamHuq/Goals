import { describe, it, expect } from 'vitest';
import { makeGoal as baseGoal } from '../../test/makeGoal';
import type { GoalWithProgress } from '../../types';
import {
  LAPSE_DAYS,
  STRETCH_RATIO,
  buildPlan,
  daysLeftIn,
  daysSinceLog,
  focusOf,
  isLapsed,
  needsFreshPlan,
} from '../welcomeBack';

function goal(over: Partial<GoalWithProgress> = {}): GoalWithProgress {
  return baseGoal({
    id: 'g',
    user_id: 'u1',
    category_id: 'c1',
    period_key: '2026-12',
    title: 'Read 310 pages',
    category: { id: 'c1', name: 'Reading', units: [] },
    target_value: 310,
    unit: 'pages',
    frequency_type: 'total',
    goal_type: 'accumulation',
    start_value: null,
    status: 'active',
    status_reason: null,
    status_note: null,
    status_decided_by: null,
    status_decided_at: null,
    current_value: 170,
    expected_value: null,
    percentage: 55,
    on_track: null,
    recent_entries: [],
    day_entries: [],
    day_entry_count: 0,
    like_count: 0,
    liked_by: [],
    ...over,
  });
}

// Dec 17: 17 days gone, 14 left (the design's example)
const TODAY = '2026-12-17';

describe('daysSinceLog / isLapsed', () => {
  it('counts calendar days from the last log', () => {
    expect(daysSinceLog('2026-12-14', '2026-12-17')).toBe(3);
    expect(daysSinceLog('2026-12-17', '2026-12-17')).toBe(0);
    expect(daysSinceLog('2026-11-28', '2026-12-02')).toBe(4);
  });

  it('is null when nothing was ever logged', () => {
    expect(daysSinceLog(null, '2026-12-17')).toBeNull();
    expect(isLapsed(null, '2026-12-17')).toBe(false);
  });

  it('is a lapse from 3 days without a log', () => {
    expect(LAPSE_DAYS).toBe(3);
    expect(isLapsed('2026-12-15', '2026-12-17')).toBe(false); // 2 days
    expect(isLapsed('2026-12-14', '2026-12-17')).toBe(true); // 3 days
    expect(isLapsed('2026-12-01', '2026-12-17')).toBe(true);
  });
});

// Monday, Wednesday and Friday. Dec 16, 2026 is a Wednesday
const MWF = { front_load: 0, weekdays: [1, 3, 5], month_amounts: null, days_off: [], phases: [] };

describe('needsFreshPlan', () => {
  it('is about planned days: a rest day is not a missed one', () => {
    expect(needsFreshPlan([goal()], '2026-12-14', TODAY)).toBe(true);
    // Logged on Friday, now Monday: nothing missed. Now Thursday: Monday and Wednesday were
    expect(needsFreshPlan([goal({ schedule: MWF })], '2026-12-11', '2026-12-14')).toBe(false);
    expect(needsFreshPlan([goal({ schedule: MWF })], '2026-12-11', '2026-12-17')).toBe(true);
    // One goal with missed days is enough
    expect(needsFreshPlan([goal({ schedule: MWF }), goal()], '2026-12-11', '2026-12-14')).toBe(true);
  });

  it('does not welcome anyone back to a goal that just started', () => {
    const started = (start: string) => [goal({ start_date: start, end_date: '2027-03-31' })];
    expect(needsFreshPlan(started('2026-12-17'), '2026-12-01', TODAY)).toBe(false);
    expect(needsFreshPlan(started('2026-12-16'), '2026-12-01', TODAY)).toBe(false);
    expect(needsFreshPlan(started('2026-12-15'), '2026-12-01', TODAY)).toBe(true);
  });
});

describe('daysLeftIn', () => {
  it('is the days after today', () => {
    expect(daysLeftIn({ daysElapsed: 17, daysInMonth: 31 })).toBe(14);
    expect(daysLeftIn({ daysElapsed: 31, daysInMonth: 31 })).toBe(0);
  });
});

describe('buildPlan', () => {
  it('shows the old daily amount and the new one for a goal that is still reachable', () => {
    const [row] = buildPlan([goal()], TODAY); // 310 target = 10 a day; 140 left over 14 days = 10 a day
    expect(row).toMatchObject({ kind: 'reachable', was: '10 pages a day', now: '10 pages a day', lowerTo: null });
    expect(row.name).toBe('Read 310 pages');
    expect(row.progress).toBe('170 pages so far');
  });

  it('rounds the new daily amount up so the plan actually gets there', () => {
    const [row] = buildPlan([goal({ target_value: 300, current_value: 120 })], TODAY);
    expect(row.now).toBe('13 pages a day'); // 180 over 14 days = 12.9
    expect(row.was).toBe('9.7 pages a day');
  });

  it('flags a goal as out of reach above 1.3 times the original daily pace, and offers a lower target', () => {
    expect(STRETCH_RATIO).toBe(1.3);
    const [row] = buildPlan(
      [goal({ title: 'Run 100 miles', unit: 'miles', target_value: 100, current_value: 38 })],
      TODAY,
    );
    // 62 over 14 days = 4.43, shown as 4.5 (rounded up), against 3.2 a day: 1.37 times
    expect(row.kind).toBe('stretch');
    expect(row.now).toBe('4.5 miles a day');
    // what the original pace (3.2 a day) would reach by the end: 38 + 3.23 * 14 = 83, rounded to 80
    expect(row.lowerTo).toBe(80);
    expect(row.note).toBe('4.5 miles a day would be a stretch. 80 keeps it realistic.');
  });

  it('counts only planned days, and says so', () => {
    // 13 planned days in December, 6 of them left after the 17th (18, 21, 23, 25, 28, 30)
    const [row] = buildPlan([goal({ title: 'Lift', unit: 'sets', target_value: 130, current_value: 40, schedule: MWF })], TODAY);
    expect(row).toMatchObject({ kind: 'stretch', was: '10 sets', now: '15 sets each planned day', lowerTo: 100 });
  });

  it('is not a stretch at exactly 1.3 times', () => {
    // target 310 (10 a day): 13 a day needed = 14 days * 13 = 182 left -> current 128
    const [row] = buildPlan([goal({ current_value: 128 })], TODAY);
    expect(row.kind).toBe('reachable');
  });

  it('gives no lower target when it would not be below the target or above what is done', () => {
    const [row] = buildPlan([goal({ target_value: 100, current_value: 0, unit: 'miles', title: 'Run' })], '2026-12-25');
    // needs 100 in 6 days = 16.7 a day vs 3.2: a stretch; original pace for 6 days = 19 -> lowering to 20
    expect(row.kind).toBe('stretch');
    expect(row.lowerTo).toBe(20);
  });

  it('says a daily goal is a fresh start', () => {
    const [row] = buildPlan(
      [goal({ title: 'Pray on time', frequency_type: 'daily', target_value: 1, unit: 'times', current_value: 9 })],
      TODAY,
    );
    expect(row).toMatchObject({
      kind: 'daily',
      now: 'Fresh start today',
      was: null,
      note: 'Daily goals just pick up from today.',
      lowerTo: null,
    });
  });

  it('says a goal that is already done needs nothing more', () => {
    const [row] = buildPlan([goal({ current_value: 320, percentage: 100 })], TODAY);
    expect(row).toMatchObject({ kind: 'done', now: 'Already done' });
  });

  it('makes a plan only for active goals', () => {
    const rows = buildPlan([goal({ id: 'a' }), goal({ id: 'b', status: 'pending' }), goal({ id: 'c', status: 'rejected' })], TODAY);
    expect(rows.map((r) => r.goalId)).toEqual(['a']);
  });

  it('shows a measurement goal the per-day move it still needs, without offering to lower it', () => {
    const [row] = buildPlan(
      [goal({ title: 'Weight', goal_type: 'measurement', unit: 'lbs', start_value: 200, target_value: 180, current_value: 196, percentage: 20 })],
      TODAY,
    );
    // 16 lbs to go over 14 days = 1.2 a day, against 20 / 31 = 0.65 a day: nearly twice
    expect(row.now).toBe('1.2 lbs a day');
    expect(row.kind).toBe('stretch');
    expect(row.lowerTo).toBeNull();
    expect(row.progress).toBe('Now at 196 lbs');
  });
});

describe('focusOf', () => {
  it('picks the goal furthest behind its original pace, with a small amount to log', () => {
    const plan = buildPlan(
      [
        goal({ id: 'a', current_value: 150 }),
        goal({ id: 'b', title: 'Run', unit: 'miles', target_value: 100, current_value: 38 }),
      ],
      TODAY,
    );
    const goals = [goal({ id: 'a', current_value: 150 }), goal({ id: 'b', title: 'Run', unit: 'miles', target_value: 100, current_value: 38 })];
    const focus = focusOf(plan, goals, TODAY);
    expect(focus?.goal.id).toBe('b');
    expect(focus?.amount).toBe(2);
  });

  it('logs a day of a daily goal', () => {
    const goals = [goal({ id: 'p', frequency_type: 'daily', target_value: 2, unit: 'times' })];
    expect(focusOf(buildPlan(goals, TODAY), goals, TODAY)).toMatchObject({ amount: 2 });
  });

  it('has no amount for a measurement goal, and no focus without goals', () => {
    const goals = [goal({ goal_type: 'measurement', start_value: 200, target_value: 180, current_value: 196, unit: 'lbs' })];
    expect(focusOf(buildPlan(goals, TODAY), goals, TODAY)?.amount).toBeUndefined();
    expect(focusOf([], [], TODAY)).toBeNull();
  });
});
