import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GoalWithProgress } from '../../types';
import { isCarryable } from '../../utils/goalMonth';
import { monthResult, previousPeriodKey, suggestCarryOver } from '../../utils/newMonth';
import { buildPlan, needsFreshPlan } from '../../utils/welcomeBack';
import { historyPeriods, personalDashboard } from '../figures';
import { startPractice } from '../session';
import { setToday } from './helpers';

/* The Month to month chapter shows a new month and a lapse on whatever day someone takes it. */

afterEach(() => {
  vi.useRealTimers();
});

const DAYS = ['2026-12-01', '2026-12-07', '2026-12-15', '2026-12-31', '2027-01-01', '2027-03-01', '2027-03-31', '2028-02-29'];

describe.each(DAYS)('the months chapter on %s', (today) => {
  const month = today.slice(0, 7);
  const last = previousPeriodKey(month);
  const start = () => {
    setToday(today);
    const { store, family } = startPractice('months', null);
    const on = (period: string, history = false) => personalDashboard(store.data, store.meId, period, today, { activeOnly: true, history });
    return { store, family, on };
  };
  const carryable = (goals: GoalWithProgress[]) => goals.filter(isCarryable);

  it('has one goal met and one missed last month, and none set for this one', () => {
    const { on } = start();
    expect(carryable(on(month).goals)).toEqual([]);
    const goals = carryable(on(last, true).goals);
    expect(monthResult(goals)).toMatchObject({ done: 1, total: 2 });
    expect(goals.map((g) => suggestCarryOver(g, 'last month').kind).sort()).toEqual(['down', 'same']);
  });

  it('carries them over for real', () => {
    const { store, on } = start();
    const goals = carryable(on(last, true).goals);
    store.carryOver(store.meId, goals.map((g) => ({ from_goal_id: g.id, target_value: suggestCarryOver(g, '').target })));
    expect(carryable(on(month).goals).map((g) => g.title)).toEqual(goals.map((g) => g.title));
  });

  it('has a longer goal out of reach first in the plan, with a lower target to offer', () => {
    const { family, on } = start();
    const plan = buildPlan(on(month).goals, today);
    expect(plan[0]).toMatchObject({ goalId: family.goals.reading, kind: 'stretch', lowerTo: 325 });
    expect(plan.map((row) => row.kind)).toEqual(['stretch', 'reachable', 'daily']);
  });

  it('opens Today on the goals: only the practice page shows Welcome back', () => {
    const { on } = start();
    const { goals, last_logged_on } = on(month);
    expect(needsFreshPlan(goals, last_logged_on, today)).toBe(false);
  });

  it('has past months to open, with goals and closed out days', () => {
    const { store } = start();
    const past = historyPeriods(store.data, store.meId).filter((p) => p < month);
    expect(past.length).toBeGreaterThanOrEqual(3);
    for (const period of past.slice(0, 3)) {
      expect(store.data.closeOuts.filter((c) => c.user_id === store.meId && c.day.startsWith(period)).length).toBeGreaterThan(10);
    }
  });
});
