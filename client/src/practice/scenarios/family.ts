import type { Scenario } from '../session';

/** Clover has just logged, with a note, and nobody has cheered it yet. */
const family: Scenario = (store, { people, types, today }) => {
  const goal = store.data.goals.find((g) => g.user_id === people.clover && g.category_id === types.reading)!;
  store.logAmount(people.clover, goal.id, today, 9, 'pages', 'The keeper did it. I knew it.');
};

export default family;
