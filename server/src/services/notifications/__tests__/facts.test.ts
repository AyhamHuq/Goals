import { pickFocusGoal } from '../facts';
import type { GoalFacts } from '../types';

function facts(overrides: Partial<GoalFacts> = {}): GoalFacts {
  return {
    goalId: 'g1',
    title: 'Read 300 pages',
    categoryName: 'Reading',
    unit: 'pages',
    frequencyType: 'total',
    goalType: 'accumulation',
    target: 300,
    done: 150,
    percentage: 50,
    paceDelta: -20,
    neededToday: 20,
    daysLeft: 13,
    requiredPerDay: 10,
    paceGapPct: 6.7,
    ...overrides,
  };
}

describe('pickFocusGoal', () => {
  it('is null with no goals', () => {
    expect(pickFocusGoal([])).toBeNull();
  });

  it('is null when every goal is on pace, ahead or done', () => {
    expect(
      pickFocusGoal([
        facts({ goalId: 'a', paceDelta: 4, neededToday: 0, paceGapPct: 0 }),
        facts({ goalId: 'b', paceDelta: 0, neededToday: 0, paceGapPct: 0 }),
        facts({ goalId: 'c', paceDelta: null, neededToday: 0, paceGapPct: 0 }),
        facts({ goalId: 'd', percentage: 100, neededToday: 0, paceGapPct: 0 }),
      ]),
    ).toBeNull();
  });

  it('picks the goal furthest behind relative to its target, not by raw amount', () => {
    const pages = facts({ goalId: 'pages', neededToday: 40, target: 600, paceGapPct: 6.7 });
    const miles = facts({ goalId: 'miles', unit: 'miles', neededToday: 8, target: 40, paceGapPct: 20 });
    expect(pickFocusGoal([pages, miles])?.goalId).toBe('miles');
    expect(pickFocusGoal([miles, pages])?.goalId).toBe('miles');
  });

  it('skips goals that are ahead even when others are only slightly behind', () => {
    const ahead = facts({ goalId: 'ahead', paceDelta: 30, neededToday: 0, paceGapPct: 0 });
    const behind = facts({ goalId: 'behind', neededToday: 1, paceGapPct: 0.3 });
    expect(pickFocusGoal([ahead, behind])?.goalId).toBe('behind');
  });

  it('breaks a tie toward the goal that is less complete, then the earlier one', () => {
    const a = facts({ goalId: 'a', paceGapPct: 10, percentage: 60 });
    const b = facts({ goalId: 'b', paceGapPct: 10, percentage: 30 });
    const c = facts({ goalId: 'c', paceGapPct: 10, percentage: 30 });
    expect(pickFocusGoal([a, b])?.goalId).toBe('b');
    expect(pickFocusGoal([a, b, c])?.goalId).toBe('b');
  });

  it('falls back to the amount over the target when a gap is not given', () => {
    const small = facts({ goalId: 'small', paceGapPct: undefined, neededToday: 5, target: 300 });
    const big = facts({ goalId: 'big', paceGapPct: undefined, neededToday: 5, target: 50 });
    expect(pickFocusGoal([small, big])?.goalId).toBe('big');
  });
});
