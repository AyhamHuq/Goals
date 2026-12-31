import { afterEach, describe, expect, it, vi } from 'vitest';
import { matchBreakdown, resolveSuggestion } from '../../constants/goalBreakdowns';
import type { Category } from '../../types';
import { phaseOn } from '../../utils/goalPlan';
import { shiftDay } from '../data';
import { personalDashboard, streakOn } from '../figures';
import { startPractice } from '../session';
import { setToday } from './helpers';

/* What chapters 2 to 7 start from, on whatever day someone takes them. */

afterEach(() => {
  vi.useRealTimers();
});

const DAYS = ['2026-12-01', '2026-12-15', '2026-12-31', '2027-01-01', '2027-02-28', '2027-03-01', '2027-03-31', '2028-02-29'];

describe.each(DAYS)('on %s', (today) => {
  const start = (chapter: string) => {
    setToday(today);
    const { store, family } = startPractice(chapter, null);
    return { store, family, me: store.meId, data: store.data, mine: () => personalDashboard(store.data, store.meId, today.slice(0, 7), today) };
  };

  it('logging: yesterday is empty, and filling it in joins the streak back up', () => {
    const { store, family, me, data, mine } = start('logging');
    expect(mine()).toMatchObject({ streak: 0 });
    expect(data.bigGoals).toEqual([]);
    store.logAmount(me, family.goals.reading, today, 2, 'chapters');
    expect(streakOn(data, me, today)).toBe(1);
    store.logAmount(me, family.goals.reading, shiftDay(today, -1), 10);
    expect(streakOn(data, me, today)).toBe(9);
    // A cheer is on a day with something logged
    for (const cheer of data.cheers.filter((c) => c.goal_id === family.goals.reading)) {
      expect(data.entries.some((e) => e.goal_id === cheer.goal_id && e.logged_for === cheer.day)).toBe(true);
    }
  });

  it('schedules: one goal still to start and one just over, and the rest as it was', () => {
    const { mine } = start('schedules');
    const now = mine();
    expect(now.upcoming!.map((g) => g.title)).toEqual(['Swim 20 hours']);
    expect([...now.ended, ...now.just_ended!].map((g) => g.title)).toEqual(['Stretch 200 minutes']);
    expect([...now.ended, ...now.just_ended!][0].percentage).toBe(100);
    expect(now.streak).toBe(8);
  });

  it('readings: the member has a weight goal in its first part, logged by weigh-ins', () => {
    const { store, family, mine } = start('readings');
    const weight = () => mine().goals.find((g) => g.category_id === family.types.weight)!;
    expect(weight()).toMatchObject({ start_value: 160, current_value: 156.9, on_track: true });
    expect(phaseOn(weight(), today)).toMatchObject({ index: 0, count: 2, direction: -1 });
    expect(weight().recent_entries!.some((e) => e.is_change)).toBe(false);
    expect(mine().streak).toBe(8);
    store.log(store.meId, { goal_id: weight().id!, change: -500, logged_unit: 'calories', logged_for: today });
    expect(weight().current_value).toBeCloseTo(156.757, 2);
    store.logAmount(store.meId, weight().id!, today, 156.5);
    expect(weight().current_value).toBe(156.5);
  });

  it('big-goals: no big goal yet, and every suggestion for a 5K has its type', () => {
    const { data } = start('big-goals');
    expect(data.bigGoals).toEqual([]);
    const types = data.types as unknown as Category[];
    const { suggestions } = matchBreakdown('Run a sub-20 5K')!;
    expect(suggestions.map((s) => resolveSuggestion(s, types).categoryId)).not.toContain(null);
  });

  it('proposals: one goal waits, one was refused with a note, and a new type is approved at once', () => {
    const { store, me, data, mine } = start('proposals');
    const status = () => Object.fromEntries(mine().goals.filter((g) => g.status !== 'active').map((g) => [g.title, g.status]));
    expect(status()).toEqual({ 'Swim 40 laps': 'pending', 'Catch up on magazines': 'rejected' });
    expect(mine().goals.find((g) => g.status === 'rejected')).toMatchObject({ status_reason: 'new_unit', status_decided_by: 'Juniper' });

    const baking = store.proposeType(me, { name: 'Baking', icon: 'star', goal_type: 'accumulation', units: [{ name: 'loaves' }] });
    const goal = store.createGoal(me, { category_id: baking.id, title: '', target_value: 4, unit: 'loaves', frequency_type: 'total', period_key: today.slice(0, 7) });
    expect(data.goals.find((g) => g.id === goal.id)!.status).toBe('active');
    expect(status()).toEqual({ 'Swim 40 laps': 'pending', 'Catch up on magazines': 'rejected' });
  });
});
