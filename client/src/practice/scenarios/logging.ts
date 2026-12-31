import { shiftDay } from '../data';
import type { Scenario } from '../session';

/** Yesterday is left empty, for the member to fill in: their streak joins back up when they do. */
const logging: Scenario = (store, { today, people, goals, bigGoal }) => {
  const yesterday = shiftDay(today, -1);
  // Today opens with the goal cards, as in chapter 1
  store.deleteBigGoal(people.me, bigGoal);

  const mine = new Set(store.data.goals.filter((g) => g.user_id === people.me).map((g) => g.id));
  for (const entry of store.data.entries.filter((e) => mine.has(e.goal_id) && e.logged_for === yesterday)) {
    store.deleteEntry(people.me, entry.id);
  }
  store.reopen(people.me, yesterday);

  // Their cheers were for what is gone now
  for (const by of [people.juniper, people.clover]) {
    store.uncheer(by, goals.reading, yesterday);
    store.cheer(by, goals.reading, shiftDay(today, -2));
  }
};

export default logging;
