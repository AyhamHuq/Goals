import { afterEach, describe, expect, it, vi } from 'vitest';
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
});
