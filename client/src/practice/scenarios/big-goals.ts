import type { Scenario } from '../session';

/**
 * No big goal yet: the member makes one. The family has the types its suggestions need, so that
 * the smaller goals can be logged at once instead of waiting for an admin.
 */
const bigGoals: Scenario = (store, { people, bigGoal }) => {
  store.deleteBigGoal(people.me, bigGoal);
  store.proposeType(people.juniper, {
    name: 'Running', icon: 'pulse', goal_type: 'accumulation',
    units: [{ name: 'miles', to_base: 1 }, { name: 'km', to_base: 0.62137 }],
  });
  store.proposeType(people.juniper, { name: '5K time', icon: 'pulse', goal_type: 'measurement', units: [{ name: 'minutes', to_base: 1 }] });
};

export default bigGoals;
