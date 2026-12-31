import type { Scenario } from '../session';

/**
 * One goal still waiting for an admin and one whose unit was refused. Juniper, the admin, approves
 * the type the member proposes in the chapter as soon as its goal is there.
 */
const proposals: Scenario = (store, { today, people, types, bigGoal }) => {
  const month = { frequency_type: 'total', period_key: today.slice(0, 7) } as const;
  // Today opens with the goal cards, as in chapter 1
  store.deleteBigGoal(people.me, bigGoal);

  const magazines = store.proposeUnit(people.me, types.reading, { name: 'magazines', to_base: 40 });
  store.createGoal(people.me, { category_id: types.reading, title: 'Catch up on magazines', target_value: 6, unit: 'magazines', ...month });
  store.decide({ id: magazines.id, approved: false, note: 'Some are thin and some are thick. Could you count pages?' });

  const swimming = store.proposeType(people.me, { name: 'Swimming', icon: 'wave', goal_type: 'accumulation', units: [{ name: 'laps' }] });
  store.createGoal(people.me, { category_id: swimming.id, title: 'Swim 40 laps', target_value: 40, unit: 'laps', ...month });

  store.on((event) => {
    if (event.type !== 'goal-created' || event.goal.status !== 'pending') return;
    store.decide({ id: event.goal.category_id!, approved: true });
  });
};

export default proposals;
