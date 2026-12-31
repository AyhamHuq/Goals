import { shiftDay } from '../data';
import type { Scenario } from '../session';

/** A weight goal for the member, down first and then a little up, so far logged by weigh-ins only. */
const readings: Scenario = (store, { today, people, types, bigGoal }) => {
  const day = (offset: number) => shiftDay(today, offset);
  // Today opens with the goal cards, as in chapter 1
  store.deleteBigGoal(people.me, bigGoal);

  const weight = store.asOf(day(-20), () =>
    store.createGoal(people.me, {
      category_id: types.weight, title: 'Fit for the summer hikes', target_value: 157, unit: 'pounds',
      frequency_type: 'total', start_value: 160, start_date: day(-20), end_date: day(80),
      schedule: { front_load: 0, weekdays: null, month_amounts: null, days_off: [], phases: [{ until: day(24), reading: 154 }] },
    }));
  [159.5, 159.1, 158.3, 157.6, 156.9].forEach((reading, i) => {
    const on = day([-17, -13, -10, -6, -3][i]);
    store.asOf(on, () => store.logAmount(people.me, weight.id, on, reading));
  });
};

export default readings;
