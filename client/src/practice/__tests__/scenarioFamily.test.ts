import { afterEach, describe, expect, it, vi } from 'vitest';
import { typeGroups, defaultType } from '../../utils/race';
import { cloversGoal } from '../../components/tour/chapters/family';
import { entriesOf } from '../data';
import { groupDashboard, seasonSummaries } from '../figures';
import { startPractice } from '../session';
import { setToday } from './helpers';

/* What the family chapter says has to be there on whatever day someone takes it. */

afterEach(() => {
  vi.useRealTimers();
});

describe.each(['2026-12-01', '2026-12-15', '2026-12-31', '2027-01-01', '2028-02-29'])('the family chapter on %s', (today) => {
  const start = () => {
    setToday(today);
    return startPractice('family', null);
  };

  it("has an entry of Clover's, with a note, that nobody has cheered", () => {
    const { store, family } = start();
    const goal = store.data.goals.find((g) => g.id === cloversGoal(family))!;
    expect(goal).toMatchObject({ user_id: family.people.clover, title: 'Finish the lighthouse series' });
    const latest = entriesOf(store.data, goal.id).pop()!;
    expect(latest).toMatchObject({ logged_for: today, note: expect.stringMatching(/\w/) });
    expect(store.cheersOn(goal.id, today)).toEqual([]);
  });

  it('has someone who logged today and someone who did not', () => {
    const { store } = start();
    const logged = groupDashboard(store.data, today.slice(0, 7), today).users.map((u) => u.goals.some((g) => g.day_entry_count > 0));
    expect(new Set(logged).size).toBe(2);
  });

  it('opens the race on reading, with chapters to pick and a season it runs over', () => {
    const { store, family } = start();
    const { users } = groupDashboard(store.data, today.slice(0, 7), today);
    const type = defaultType(typeGroups(users, store.meId, ''))!;
    expect(type.id).toBe(family.types.reading);
    expect(type.units.map((u) => u.name)).toContain('chapters');
    const [season] = seasonSummaries(store.data);
    expect(season.start_date <= today && season.end_date >= today).toBe(true);
  });
});
