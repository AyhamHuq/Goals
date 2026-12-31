import { afterEach, describe, expect, it, vi } from 'vitest';
import { inNewMonthWindow } from '../../utils/newMonth';
import { goalFigures, paceStatus } from '../../utils/pace';
import { needsFreshPlan } from '../../utils/welcomeBack';
import { compareGroup } from '../compare';
import { groupDashboard, historyPeriods, personalDashboard, seasonSummaries } from '../figures';
import { startPractice } from '../session';
import { setToday, wholeFamily } from './helpers';

/* The practice family has to look right on whatever day someone takes the tour. */

afterEach(() => {
  vi.useRealTimers();
});

const DAYS = ['2026-12-01', '2026-12-15', '2026-12-31', '2027-01-01', '2027-02-28', '2027-03-01', '2027-03-31', '2028-02-29'];

describe.each(DAYS)('the practice family on %s', (today) => {
  const month = today.slice(0, 7);
  const family = () => {
    setToday(today);
    return wholeFamily();
  };

  it('has only logs and close-outs up to today, inside their goal dates', () => {
    const { data } = family().store;
    expect(data.entries.length).toBeGreaterThan(100);
    for (const entry of data.entries) {
      const goal = data.goals.find((g) => g.id === entry.goal_id)!;
      expect(entry.logged_for <= today && entry.logged_for >= goal.start_date && entry.logged_for <= goal.end_date).toBe(true);
      expect(entry.value).toBeGreaterThan(0);
    }
    expect([...data.closeOuts, ...data.cheers].every((c) => c.day <= today)).toBe(true);
    expect(data.goals.every((g) => g.start_date <= g.end_date && g.status === 'active')).toBe(true);
    expect(JSON.stringify(data)).not.toMatch(/NaN|Invalid/);
  });

  it('gives the member one goal on pace, one close and one behind, and today still to log', () => {
    const { store, people, goals } = family();
    const mine = personalDashboard(store.data, people.me, month, today);
    const status = (id: string) => paceStatus(mine.goals.find((g) => g.id === id)!, today);
    expect([status(goals.reading), status(goals.fitness), status(goals.language)]).toEqual(['on', 'close', 'behind']);
    expect(mine.goals.flatMap((g) => g.day_entries)).toEqual([]);
    expect(mine).toMatchObject({ streak: 8, day_completed: false, upcoming: [], ended: [] });
    expect(mine.active_challenge).toMatchObject({ days_remaining: 10, total_days: 21, leader_name: 'Clover', leader_set_by_name: 'Juniper' });
  });

  it('shows each goal in the unit its title names', () => {
    const { store, people } = family();
    for (const goal of personalDashboard(store.data, people.me, month, today).goals) {
      expect(goal.title).toMatch(/page|minute/);
      expect([goal.title, goalFigures(goal).unit]).toEqual([goal.title, goal.title!.includes('page') ? 'pages' : 'minutes']);
    }
  });

  it('opens on Today, not on New month or Welcome back', () => {
    const { store, people, goals } = family();
    const mine = personalDashboard(store.data, people.me, month, today);
    expect(needsFreshPlan(mine.goals, mine.last_logged_on, today)).toBe(false);
    if (inNewMonthWindow(today)) {
      const made = new Date(mine.goals.find((g) => g.id === goals.mindfulness)!.created_at!);
      expect(made.getDate()).toBe(1);
      expect(made.getMonth() + 1).toBe(Number(month.slice(5)));
    }
  });

  it('has people to look at and a race with something in it', () => {
    const { store, types, season } = family();
    const everyone = groupDashboard(store.data, month, today).users;
    expect(everyone.map((u) => u.goals.length > 0)).toEqual([true, true, true, true]);
    expect(everyone.slice(1).filter((u) => u.goals.some((g) => g.day_entry_count > 0)).length).toBeGreaterThanOrEqual(2);
    for (const over of [month, store.data.seasons.find((s) => s.id === season)!]) {
      const race = compareGroup(store.data, types.reading, over, today);
      expect(race.members).toHaveLength(4);
      expect(race.members.filter((m) => m.total > 0).length).toBeGreaterThanOrEqual(2);
    }
    expect(seasonSummaries(store.data)[0]).toMatchObject({ goal_count: 4, people: { length: 4 } });
  });

  it('has three past months, with goals met and missed', () => {
    const { store, people } = family();
    const periods = historyPeriods(store.data, people.me);
    expect(periods.length).toBeGreaterThanOrEqual(4);
    const past = periods.filter((p) => p < month).slice(0, 3);
    expect(past).toHaveLength(3);
    const goals = past.flatMap((p) => personalDashboard(store.data, people.me, p, today, { history: true }).goals);
    const done = goals.filter((g) => !g.month).map((g) => g.percentage >= 100);
    expect(done).toContain(true);
    expect(done).toContain(false);
  });

  it('starts chapter 1 on the goal cards', () => {
    setToday(today);
    const { store } = startPractice('basics', null);
    expect(store.data.bigGoals).toEqual([]);
    expect(personalDashboard(store.data, store.meId, month, today).goals).toHaveLength(4);
  });
});

it('uses the real name and colour, always as a member, and starts fresh each time', () => {
  const person = { display_name: 'Test Person', avatar_color: '#0288d1' };
  const first = startPractice('a chapter without extras', person);
  expect(first.store.me).toMatchObject({ ...person, role: 'member' });
  expect(first.store.data.members.filter((m) => m.role === 'admin')).toHaveLength(1);
  first.store.deleteGoal(first.store.meId, first.store.data.goals[0].id);
  const second = startPractice('a chapter without extras', person);
  expect(second.store.data.goals.length).toBe(first.store.data.goals.length + 1);
});
