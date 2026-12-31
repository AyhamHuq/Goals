import { shiftDay } from '../data';
import type { Scenario } from '../session';

/** A goal still to start and one just over, so Coming up and Ended are there whatever dates the member picks. */
const schedules: Scenario = (store, { today, people, types }) => {
  const day = (offset: number) => shiftDay(today, offset);
  store.asOf(day(-3), () =>
    store.createGoal(people.me, {
      category_id: types.fitness, title: 'Swim 20 hours', target_value: 20, unit: 'hours',
      frequency_type: 'total', start_date: day(12), end_date: day(100),
    }));
  const stretching = store.asOf(day(-24), () =>
    store.createGoal(people.me, {
      category_id: types.mindfulness, title: 'Stretch 200 minutes', target_value: 200, unit: 'minutes',
      frequency_type: 'total', start_date: day(-24), end_date: day(-2),
    }));
  for (const n of [-23, -21, -18, -16, -13, -11, -8, -6, -4, -2]) {
    store.asOf(day(n), () => store.logAmount(people.me, stretching.id, day(n), 20));
  }
};

export default schedules;
