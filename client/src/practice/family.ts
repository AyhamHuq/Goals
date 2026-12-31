import type { NotificationPreferences } from '../api/notifications';
import { localToday } from '../utils/goalMonth';
import { previousPeriodKey } from '../utils/newMonth';
import { daysBetween, monthDays, shiftDay } from './data';
import type { PracticePerson } from './session';
import { PracticeStore } from './store';

/*
 * The family every chapter starts from. All of it is invented, and dated from today so it looks
 * right on any day of the year. The member has logged up to yesterday, which leaves today for them.
 */

/** The ids a chapter's scenario needs to build on the family. */
export interface Family {
  store: PracticeStore;
  today: string;
  /** Member ids; `me` is the person taking the tour and `juniper` the admin */
  people: { me: string; juniper: string; basil: string; clover: string };
  /** Goal type ids */
  types: { reading: string; fitness: string; languages: string; mindfulness: string; weight: string };
  season: string;
  /** The member's own goals: reading is on pace, fitness close and language behind */
  goals: { reading: string; fitness: string; language: string; mindfulness: string };
  bigGoal: string;
}

const notifications = (): NotificationPreferences => ({
  push_reminders_enabled: true,
  reminder_hour: 20,
  smart_timing: true,
  usual_log_hour: 20,
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  quiet_start: 22,
  quiet_end: 7,
  daily_cap: 2,
  channels: {
    pace: { push: true, email: false },
    streak: { push: true, email: false },
    milestone: { push: true, email: false },
    family: { push: true, email: false },
    planning: { push: true, email: true },
    recap: { push: false, email: true },
    welcome_back: { push: true, email: true },
    group: { push: true, email: false },
  },
});

/** The member did nothing on this day, so their streak is 8 days. */
const QUIET_DAY = -9;

export function buildFamily(person: PracticePerson | null): Family {
  const today = localToday();
  const day = (offset: number) => shiftDay(today, offset);
  const thisMonth = today.slice(0, 7);

  const store = new PracticeStore(
    { display_name: person?.display_name ?? 'You', avatar_color: person?.avatar_color ?? '#1976d2' },
    notifications(),
  );
  const me = store.meId;
  const juniper = store.addMember({ display_name: 'Juniper', avatar_color: '#388e3c', role: 'admin' }).id;
  const basil = store.addMember({ display_name: 'Basil', avatar_color: '#f57c00' }).id;
  const clover = store.addMember({ display_name: 'Clover', avatar_color: '#7b1fa2' }).id;

  // An admin's proposals are approved at once
  const type = (name: string, icon: string, units: [string, number][], goal_type: 'accumulation' | 'measurement' = 'accumulation') =>
    store.proposeType(juniper, { name, icon, goal_type, units: units.map(([unit, to_base]) => ({ name: unit, to_base })) }).id;
  const types = {
    reading: type('Reading', 'book', [['pages', 1], ['chapters', 15], ['audiobook hours', 30]]),
    fitness: type('Fitness', 'pulse', [['minutes', 1], ['hours', 60]]),
    languages: type('Languages', 'speech', [['minutes', 1], ['lessons', 10]]),
    // The second unit also keeps the figures in minutes: without one the app turns them into hours
    mindfulness: type('Mindfulness', 'leaf', [['minutes', 1], ['sittings', 10]]),
    weight: type('Weight', 'scale', [['pounds', 1], ['kilograms', 2.2046226218], ['calories', 0.0002857142857]], 'measurement'),
  };

  /** Logs `amounts` over and over from one day to another; 0 is a day without a log. */
  const logDays = (by: string, goalId: string, from: string, to: string, amounts: number[], unit?: string) => {
    for (let i = 0; i <= daysBetween(from, to); i++) {
      const on = shiftDay(from, i);
      const amount = amounts[i % amounts.length];
      if (amount && !(by === me && on === day(QUIET_DAY))) store.asOf(on, () => store.logAmount(by, goalId, on, amount, unit));
    }
  };

  const season = store.addSeason({ name: 'Family reading weeks', start_date: day(-20), end_date: day(21) }).id;

  // ── The member ──────────────────────────────────────────────────────────

  const bigGoal = store.createBigGoal(me, {
    title: 'Chat with a neighbour in Portuguese',
    note: 'Ten minutes, no phone, no notes.',
    target_date: day(59),
  }).id;

  const longer = store.asOf(day(-30), () => ({
    reading: store.createGoal(me, {
      category_id: types.reading, title: 'Read 420 pages together', target_value: 420, unit: 'pages',
      frequency_type: 'total', season_id: season,
    }).id,
    fitness: store.createGoal(me, {
      category_id: types.fitness, title: 'Move 150 minutes a week', target_value: 150, unit: 'minutes',
      frequency_type: 'weekly', start_date: day(-24), end_date: day(17),
    }).id,
    language: store.createGoal(me, {
      category_id: types.languages, title: 'Portuguese, 20 minutes a day', target_value: 20, unit: 'minutes',
      frequency_type: 'daily', start_date: day(-30), end_date: day(59), big_goal_id: bigGoal,
    }).id,
  }));
  logDays(me, longer.reading, day(-20), day(-1), [12, 10, 14, 8, 12, 15, 10]);
  logDays(me, longer.fitness, day(-24), day(-1), [30, 0, 25, 20, 0, 40, 25]);
  logDays(me, longer.language, day(-30), day(-1), [20, 15, 0, 20, 10, 0, 20]);
  store.asOf(day(-1), () => store.logAmount(me, longer.reading, day(-1), 1, 'chapters', 'Stayed up for one more chapter'));

  // Month goals: these are what History, New month and copying forward are about
  const mindful = (month: string) =>
    store.asOf(monthDays(month).first, () =>
      store.createGoal(me, {
        category_id: types.mindfulness, title: 'Ten quiet minutes a day', target_value: 10, unit: 'minutes',
        frequency_type: 'daily', period_key: month,
      }).id);
  const reading = (month: string) =>
    store.asOf(monthDays(month).first, () =>
      store.createGoal(me, {
        category_id: types.reading, title: 'Read 240 pages', target_value: 240, unit: 'pages',
        frequency_type: 'total', period_key: month,
      }).id);
  const logMonth = (goalId: string, month: string, amounts: number[]) =>
    logDays(me, goalId, monthDays(month).first, monthDays(month).last, amounts);

  const lastMonth = previousPeriodKey(thisMonth);
  const twoAgo = previousPeriodKey(lastMonth);
  const threeAgo = previousPeriodKey(twoAgo);
  logMonth(mindful(threeAgo), threeAgo, [10, 0, 10, 15, 0]);
  logMonth(reading(threeAgo), threeAgo, [10, 12, 0, 8]);
  logMonth(mindful(twoAgo), twoAgo, [10, 15, 0, 10]);
  logMonth(reading(twoAgo), twoAgo, [10, 8, 12, 0, 15]);
  logMonth(mindful(lastMonth), lastMonth, [10, 15, 10, 12]);
  const goals = { ...longer, mindfulness: mindful(thisMonth) };
  if (day(-1) >= `${thisMonth}-01`) logDays(me, goals.mindfulness, `${thisMonth}-01`, day(-1), [10, 12, 10, 0]);

  for (const n of [-12, -8, -6, -5, -3, -2, -1]) store.closeOut(me, day(n));

  // ── The others ──────────────────────────────────────────────────────────

  const juniperReading = store.asOf(day(-20), () =>
    store.createGoal(juniper, {
      category_id: types.reading, title: 'A shelf of mysteries', target_value: 500, unit: 'pages',
      frequency_type: 'total', season_id: season,
    }).id);
  logDays(juniper, juniperReading, day(-20), day(0), [18, 0, 22, 14, 10, 0, 16]);
  const juniperFitness = store.asOf(day(-15), () =>
    store.createGoal(juniper, {
      category_id: types.fitness, title: 'Two long walks a week', target_value: 2, unit: 'hours',
      frequency_type: 'weekly', start_date: day(-15), end_date: day(40),
    }).id);
  logDays(juniper, juniperFitness, day(-15), day(0), [1, 0, 0, 1, 0, 0.5, 0]);

  const basilReading = store.asOf(day(-20), () =>
    store.createGoal(basil, {
      category_id: types.reading, title: 'Read 30 chapters', target_value: 30, unit: 'chapters',
      frequency_type: 'total', season_id: season,
    }).id);
  logDays(basil, basilReading, day(-20), day(0), [1, 0, 1, 0, 0, 1, 1]);
  const basilWeight = store.asOf(day(-20), () =>
    store.createGoal(basil, {
      category_id: types.weight, title: 'Feel lighter on the hills', target_value: 194, unit: 'pounds',
      frequency_type: 'total', start_value: 200, start_date: day(-20), end_date: day(39),
    }).id);
  [-17, -13, -10, -6, -3].forEach((n, i) =>
    store.asOf(day(n), () => store.logAmount(basil, basilWeight, day(n), [199.6, 199.2, 199.4, 198.6, 198.2][i])),
  );
  store.asOf(day(-1), () =>
    store.log(basil, { goal_id: basilWeight, change: -400, logged_unit: 'calories', logged_for: day(-1) }),
  );

  const cloverReading = store.asOf(day(-20), () =>
    store.createGoal(clover, {
      category_id: types.reading, title: 'Finish the lighthouse series', target_value: 300, unit: 'pages',
      frequency_type: 'total', season_id: season,
    }).id);
  logDays(clover, cloverReading, day(-20), day(-1), [6, 5, 0, 8, 0, 7, 4]);
  const cloverFitness = store.asOf(day(-18), () =>
    store.createGoal(clover, {
      category_id: types.fitness, title: 'Dance every day', target_value: 15, unit: 'minutes',
      frequency_type: 'daily', start_date: day(-18), end_date: day(25),
    }).id);
  logDays(clover, cloverFitness, day(-18), day(0), [15, 20, 15, 10, 20, 15]);

  for (const n of [-4, -2, -1]) store.closeOut(juniper, day(n));
  for (const n of [-3, -1, 0]) store.closeOut(clover, day(n));

  store.cheer(juniper, goals.reading, day(-1));
  store.cheer(clover, goals.reading, day(-1));
  store.cheer(basil, goals.fitness, day(-2));
  store.cheer(me, basilReading, day(-1));
  store.cheer(basil, cloverFitness, day(0));

  store.setChallenge({
    start_date: day(-10),
    end_date: day(10),
    gift_card_name: 'Corner bookshop',
    gift_card_amount: '25',
    leader_id: clover,
    leader_set_by: juniper,
    leader_set_at: `${day(-2)}T12:00:00.000Z`,
  });

  return { store, today, people: { me, juniper, basil, clover }, types, season, goals, bigGoal };
}
