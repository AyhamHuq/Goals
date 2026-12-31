import type { Scenario } from '../session';

/** Chapter 1 reads goal cards, so Today opens with them: the big goal's strip would come first. */
const basics: Scenario = (store, { people, bigGoal }) => {
  store.deleteBigGoal(people.me, bigGoal);
};

export default basics;
