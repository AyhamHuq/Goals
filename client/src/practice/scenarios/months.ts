import { monthDays, shiftDay } from '../data';
import { previousPeriodKey } from '../../utils/newMonth';
import type { Scenario } from '../session';

/** Days without reading, which puts that goal out of reach */
const NOT_READ = 10;

/**
 * Last month had two goals of one month, one met and one missed, and nothing is set for this month.
 * Reading has stood still for a while, for Welcome back; the other goals have not, or Today itself
 * would open on that screen.
 */
const months: Scenario = (store, { people, goals, today, bigGoal }) => {
  const { me, juniper } = people;
  store.deleteBigGoal(me, bigGoal); // its strip comes before the goals on Today
  store.deleteGoal(me, goals.mindfulness);

  const lastMonth = previousPeriodKey(today.slice(0, 7));
  const { first } = monthDays(lastMonth);
  const drawing = store.proposeType(juniper, { name: 'Drawing', icon: 'star', goal_type: 'accumulation', units: [{ name: 'sketches' }] });
  const sketchbook = store.asOf(first, () =>
    store.createGoal(me, {
      category_id: drawing.id, title: 'Fill a sketchbook', target_value: 20, unit: 'sketches',
      frequency_type: 'total', period_key: lastMonth,
    }));
  for (let i = 0; i < 16; i++) {
    const day = shiftDay(first, Math.floor(i * 1.6));
    store.asOf(day, () => store.logAmount(me, sketchbook.id, day, 1));
  }

  const lately = shiftDay(today, -NOT_READ);
  for (const entry of store.data.entries.filter((e) => e.goal_id === goals.reading && e.logged_for >= lately)) {
    store.deleteEntry(me, entry.id);
  }

  // Days closed out, for the calendars in History
  let month = lastMonth;
  for (const every of [4, 3, 5]) {
    const { first: from, last } = monthDays(month);
    for (let day = from, n = 1; day <= last; day = shiftDay(day, 1), n++) if (n % every !== 0) store.closeOut(me, day);
    month = previousPeriodKey(month);
  }
};

export default months;
