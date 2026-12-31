import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultSchedule } from '../../utils/goalSchedule';
import type { GoalSchedule } from '../../utils/goalPlan';
import { compareGroup } from '../compare';
import { bigGoals, goalOn, groupDashboard, historyPeriods, personalDashboard, recentPace, streakOn } from '../figures';
import { entriesOf, shiftDay } from '../data';
import { chainReadings } from '../readingChain';
import { setToday, smallFamily } from './helpers';

/*
 * The expected values are the server's own: each block names the test it is from
 * (server/src/services/__tests__ and server/src/routes/__tests__).
 */

afterEach(() => {
  vi.useRealTimers();
});

const schedule = (over: Partial<GoalSchedule>): GoalSchedule => ({ ...defaultSchedule(), ...over });

type Fam = ReturnType<typeof smallFamily>;
const goalAt = (f: Fam, id: string, day: string) =>
  goalOn(f.store.data, f.store.data.goals.find((g) => g.id === id)!, day.slice(0, 7), day);

describe('one-month goals (dashboardService.test)', () => {
  let f: Fam;
  beforeEach(() => {
    setToday('2026-04-10');
    f = smallFamily();
  });

  it('total: 1 of 4 books by April 10', () => {
    const books = f.type('Books', [['books', 1]]);
    const id = f.goal(f.me, books, { period_key: '2026-04', unit: 'books', target_value: 4 });
    f.store.logAmount(f.me, id, '2026-04-05', 1);
    expect(goalAt(f, id, '2026-04-10')).toMatchObject({ current_value: 1, percentage: 25, expected_value: 1.33, on_track: false, month: null });
  });

  it('daily: 1 km a day', () => {
    const run = f.type('Jogging', [['km', 1]]);
    const id = f.goal(f.me, run, { period_key: '2026-04', unit: 'km', target_value: 1, frequency_type: 'daily' });
    f.store.logAmount(f.me, id, '2026-04-10', 10);
    expect(goalAt(f, id, '2026-04-10')).toMatchObject({ expected_value: 10, on_track: true, percentage: 33.33 });
  });

  it('a reading: 90 down to 75 kg, now 82.5', () => {
    const weight = f.type('Weight', [['kg', 1]], 'measurement');
    const id = f.goal(f.me, weight, { period_key: '2026-04', unit: 'kg', target_value: 75, start_value: 90 });
    expect(goalAt(f, id, '2026-04-10').current_value).toBe(90);
    f.store.logAmount(f.me, id, '2026-04-08', 82.5);
    expect(goalAt(f, id, '2026-04-10')).toMatchObject({ current_value: 82.5, percentage: 50, expected_value: 85, on_track: true });
  });
});

describe('longer goals (goalDates.integration.test)', () => {
  let f: Fam;
  let id: string;
  beforeEach(() => {
    setToday('2027-02-10');
    f = smallFamily();
    const reading = f.type('Reading', [['pages', 1]]);
    id = f.goal(f.me, reading, { start_date: '2027-01-01', end_date: '2027-03-31', target_value: 900 });
    f.store.logAmount(f.me, id, '2027-01-20', 310);
    f.store.logAmount(f.me, id, '2027-02-05', 70);
  });

  it('shows the whole goal and its share of the month', () => {
    const [goal] = personalDashboard(f.store.data, f.me, '2027-02', '2027-02-10').goals;
    expect(goal).toMatchObject({ current_value: 380, expected_value: 410, percentage: 42.22, on_track: false });
    expect(goal.month).toEqual({ planned: 280, done: 70, percentage: 25 });
  });

  it('stands in History as it was when the month ended', () => {
    expect(historyPeriods(f.store.data, f.me)).toEqual(['2027-02', '2027-01']);
    const january = personalDashboard(f.store.data, f.me, '2027-01', '2027-02-10', { history: true });
    expect(january.selected_day).toBe('2027-01-31');
    expect(january.goals[0]).toMatchObject({ current_value: 310, expected_value: 310, month: { percentage: 100 } });
  });
});

describe('schedules (goalPlan.test)', () => {
  let f: Fam;
  let reading: string;
  beforeEach(() => {
    setToday('2027-01-20');
    f = smallFamily();
    reading = f.type('Reading', [['pages', 1]]);
  });

  it.each([
    ['an aggressive total', { end_date: '2027-03-31', target_value: 600, schedule: schedule({ front_load: 1 }) }, '2027-02-14', 450],
    ['a weekly one on three days', { end_date: '2027-01-14', target_value: 15, frequency_type: 'weekly', schedule: schedule({ weekdays: [1, 3, 5] }) }, '2027-01-05', 10],
    ['a daily one on three days', { end_date: '2027-01-14', target_value: 2, frequency_type: 'daily', schedule: schedule({ weekdays: [1, 3, 5] }) }, '2027-01-14', 12],
    ['dates off', { end_date: '2027-01-10', target_value: 60, schedule: schedule({ days_off: [{ from: '2027-01-05', to: '2027-01-08' }] }) }, '2027-01-08', 40],
  ] as const)('%s', (_name, over, day, expected) => {
    const id = f.goal(f.me, reading, { start_date: '2027-01-01', ...over } as Parameters<Fam['goal']>[2]);
    expect(goalAt(f, id, day).expected_value).toBeCloseTo(expected, 1);
  });

  it('a weekly goal counts exact weeks', () => {
    const id = f.goal(f.me, reading, { start_date: '2027-01-01', end_date: '2027-02-15', target_value: 10, frequency_type: 'weekly' });
    expect(goalAt(f, id, '2027-02-15').expected_value).toBeCloseTo((10 * 46) / 7, 1);
  });

  it('turning points: cut to 150, then up to 160', () => {
    const weight = f.type('Weight', [['pounds', 1]], 'measurement');
    const id = f.goal(f.me, weight, {
      unit: 'pounds', start_value: 158, target_value: 160, start_date: '2027-01-01', end_date: '2027-07-31',
      schedule: schedule({ phases: [{ until: '2027-03-31', reading: 150 }] }),
    });
    f.store.logAmount(f.me, id, '2027-02-14', 153.6);
    expect(goalAt(f, id, '2027-02-14')).toMatchObject({ expected_value: 154, on_track: true });
    f.store.logAmount(f.me, id, '2027-05-31', 155);
    expect(goalAt(f, id, '2027-05-31')).toMatchObject({ expected_value: 155, percentage: 72.22 });
  });
});

describe('weight logged in calories', () => {
  const units = [{ name: 'pounds', to_base: 1 }, { name: 'calories', to_base: 0.0002857142857 }];
  const change = (logged_value: number, logged_unit = 'calories') => ({ value: 0, is_change: true, logged_value, logged_unit });
  const reading = (value: number) => ({ value, is_change: false, logged_value: null, logged_unit: null });
  const values = (entries: ReturnType<typeof change | typeof reading>[], over = {}) =>
    chainReadings({ start_value: 180, unit: 'pounds', units, ...over }, entries).map((e) => e.value);

  it('chains like readingChain.test', () => {
    expect(values([change(-500), change(200)])).toEqual([179.8571, 179.9143]);
    expect(values([change(-500), reading(178.6), change(-3500)])).toEqual([179.8571, 178.6, 177.6]);
    expect(values([change(-0.5, 'Pounds')])).toEqual([179.5]);
    expect(values([change(-1, 'pounds')], { start_value: 10000, unit: 'calories' })[0]).toBeCloseTo(6500, 2);
    expect(values(Array.from({ length: 30 }, () => change(-5)))[29]).toBeCloseTo(180 - 150 / 3500, 4);
    expect(values([{ ...change(-5, 'stone'), value: 172.6 }, change(-3500)])).toEqual([172.6, 171.6]);
  });

  describe('through the store (progress.changes.integration.test)', () => {
    let f: Fam;
    let weight: string;
    let id: string;
    const calories = (day: string, amount: number) =>
      f.store.log(f.me, { goal_id: id, change: amount, logged_unit: 'calories', logged_for: day });
    const weighIn = (day: string, value: number) => f.store.log(f.me, { goal_id: id, value, logged_for: day });
    const readings = () => entriesOf(f.store.data, id).map((e) => e.value);

    beforeEach(() => {
      setToday('2027-02-04');
      f = smallFamily();
      weight = f.type('Weight', [['pounds', 1], ['calories', 0.0002857142857]], 'measurement');
      id = f.goal(f.me, weight, {
        unit: 'pounds', start_value: 180, target_value: 172.6, start_date: '2027-01-01', end_date: '2027-03-08',
        schedule: schedule({ phases: [{ until: '2027-01-31', reading: 176.6 }, { until: '2027-02-07', reading: 177.6 }] }),
      });
    });

    it('answers with the reading a change leads to, and carries on from a weigh-in', () => {
      expect(calories('2027-01-01', -500)).toMatchObject({ value: 179.8571, is_change: true, logged_value: -500, logged_unit: 'calories' });
      calories('2027-01-01', 150);
      weighIn('2027-01-02', 179.4);
      calories('2027-01-03', -350);
      expect(readings()).toEqual([179.8571, 179.9, 179.4, 179.3]);
    });

    it('takes a change in the goal unit when none is given', () => {
      expect(f.store.log(f.me, { goal_id: id, change: -0.4, logged_for: '2027-01-01' })).toMatchObject({ value: 179.6, logged_unit: 'pounds' });
    });

    it('moves later days when a missed one is filled in, up to the next weigh-in', () => {
      calories('2027-01-03', -350);
      weighIn('2027-01-05', 178.6);
      calories('2027-01-06', -350);
      calories('2027-01-01', -350);
      expect(readings()).toEqual([179.9, 179.8, 178.6, 178.5]);
      weighIn('2027-01-02', 179.6);
      expect(readings()).toEqual([179.9, 179.6, 179.5, 178.6, 178.5]);
    });

    it('follows an edit, a move, a deletion and an edited start', () => {
      const first = calories('2027-01-01', -350).id;
      calories('2027-01-02', -350);
      expect(f.store.editEntry(f.me, first, { change: -700, logged_unit: 'calories' })).toMatchObject({ value: 179.8, logged_value: -700 });
      expect(readings()).toEqual([179.8, 179.7]);
      expect(f.store.editEntry(f.me, first, { logged_for: '2027-01-04' }).value).toBe(179.7);
      expect(readings()).toEqual([179.9, 179.7]);
      f.store.deleteEntry(f.me, first);
      expect(readings()).toEqual([179.9]);
      f.store.updateGoal(f.me, id, { start_value: 180.6 });
      expect(readings()).toEqual([180.5]);
    });

    it('is on pace in the week that goes up, and in the race in pounds', () => {
      weighIn('2027-01-31', 176.6);
      for (let d = 1; d <= 4; d++) calories(`2027-02-0${d}`, 500);
      const goal = goalAt(f, id, '2027-02-04');
      expect(goal.on_track).toBe(true);
      expect(goal.current_value).toBeCloseTo(177.1714, 3);
      expect(compareGroup(f.store.data, weight, '2027-02', '2027-02-04').members[0].total).toBeCloseTo(0.57, 2);
    });
  });
});

describe('streaks (streakService.test)', () => {
  it.each([
    ['four days up to today', ['10', '09', '08', '07'], 4],
    ['a gap ends it', ['10', '09', '07', '06'], 2],
    ['today still open', ['09', '08', '07'], 3],
    ['nothing since the day before yesterday', ['08', '07'], 0],
  ])('%s', (_name, days, streak) => {
    setToday('2026-04-10');
    const { store, me, type, goal } = smallFamily();
    const id = goal(me, type('Reading', [['pages', 1]]), { period_key: '2026-04' });
    // A log and a close-out count the same
    days.forEach((d, i) => (i % 2 ? store.closeOut(me, `2026-04-${d}`) : store.logAmount(me, id, `2026-04-${d}`, 1)));
    expect(streakOn(store.data, me, '2026-04-10')).toBe(streak);
  });
});

describe('logging ahead (loggedAhead.integration.test)', () => {
  const day = (offset: number) => shiftDay('2031-03-10', offset);
  let f: Fam;
  let id: string;
  const personal = (viewed: string) => personalDashboard(f.store.data, f.me, viewed.slice(0, 7), viewed);
  beforeEach(() => {
    setToday(day(0));
    f = smallFamily();
    id = f.goal(f.me, f.type('Reading', [['pages', 1]]), { period_key: '2031-03', target_value: 310 });
  });

  it('is accepted for any day of the goal, and shows from that day on only', () => {
    expect(f.store.logAmount(f.me, id, day(3), 10).logged_for).toBe(day(3));
    expect(personal(day(0)).goals[0]).toMatchObject({ current_value: 0, recent_entries: [] });
    expect(personal(day(2)).goals[0].current_value).toBe(0);
    expect(personal(day(3)).goals[0]).toMatchObject({ current_value: 10, day_entry_count: 1 });
    expect(personal(day(4)).goals[0]).toMatchObject({ current_value: 10, day_entry_count: 0 });
    expect(() => f.store.logAmount(f.me, id, '2031-04-01', 10)).toThrow("outside this goal's dates");
  });

  it('leaves the streak and "last logged" at today while looking ahead', () => {
    for (const n of [-1, 0, 1, 2, 5]) f.store.logAmount(f.me, id, day(n), 10);
    for (const n of [0, 2, 5, 9, 25]) {
      expect(personal(day(n))).toMatchObject({ streak: 2, last_logged_on: day(0) });
    }
  });

  it('does not make a quiet member look active', () => {
    f.store.logAmount(f.me, id, day(-5), 10);
    f.store.logAmount(f.me, id, day(4), 10);
    expect(personal(day(0))).toMatchObject({ streak: 0, last_logged_on: day(-5) });
  });

  it('counts on its day once that day comes', () => {
    f.store.logAmount(f.me, id, day(1), 10);
    setToday(day(1));
    expect(personal(day(1))).toMatchObject({ streak: 1, last_logged_on: day(1) });
  });

  it('chains a change logged ahead in date order, so an earlier weigh-in moves it', () => {
    const weight = f.type('Weight', [['pounds', 1]], 'measurement');
    const scale = f.goal(f.me, weight, { period_key: '2031-03', unit: 'pounds', start_value: 180, target_value: 176 });
    const ahead = f.store.log(f.me, { goal_id: scale, change: -1, logged_for: day(3) });
    expect(ahead.value).toBe(179);
    f.store.logAmount(f.me, scale, day(0), 178);
    expect(entriesOf(f.store.data, scale).map((e) => e.value)).toEqual([178, 177]);
    expect(goalAt(f, scale, day(0)).current_value).toBe(178);
  });

  it('counts the streak of a month looked back on as of today, like the server', () => {
    f.store.logAmount(f.me, id, day(0), 10);
    expect(personalDashboard(f.store.data, f.me, '2031-02', day(0), { history: true })).toMatchObject({ streak: 1, selected_day: '2031-02-28' });
  });
});

describe('recent pace (recentPace.integration.test)', () => {
  let f: Fam;
  let reading: string;
  let id: string;
  beforeEach(() => {
    setToday('2026-12-30');
    f = smallFamily();
    reading = f.type('Reading', [['pages', 1], ['chapters', 20]]);
    id = f.goal(f.me, reading, { start_date: '2026-10-01', end_date: '2027-01-31' });
  });

  it('averages over 28 days in the main unit', () => {
    const chapters = f.goal(f.me, reading, { unit: 'chapters', period_key: '2026-12' });
    f.store.logAmount(f.me, id, '2026-10-01', 500);
    f.store.logAmount(f.me, id, '2026-12-02', 40);
    f.store.logAmount(f.me, id, '2026-12-01', 999);
    f.store.logAmount(f.me, chapters, '2026-12-29', 2);
    f.store.logAmount(f.layla, f.goal(f.layla, reading, { period_key: '2026-12' }), '2026-12-20', 999);
    expect(recentPace(f.store.data, f.me, reading)).toEqual({ days: 28, per_day: 2.86, unit: 'pages' });
  });

  it('ends today once something is logged today', () => {
    f.store.logAmount(f.me, id, '2026-10-01', 1);
    f.store.logAmount(f.me, id, '2026-12-02', 40);
    f.store.logAmount(f.me, id, '2026-12-30', 56);
    expect(recentPace(f.store.data, f.me, reading)).toEqual({ days: 28, per_day: 2, unit: 'pages' });
  });

  it.each([['2026-12-20', 100, 10], ['2026-12-28', 70, 7]])('counts from the first log (%s), but at least 7 days', (day, amount, days) => {
    f.store.logAmount(f.me, id, day, amount);
    expect(recentPace(f.store.data, f.me, reading)).toEqual({ days, per_day: 10, unit: 'pages' });
  });

  it('has none without recent logs, or for a reading', () => {
    expect(recentPace(f.store.data, f.me, reading)).toEqual({ days: 28, per_day: null, unit: 'pages' });
    f.store.logAmount(f.me, id, '2026-10-01', 100);
    expect(recentPace(f.store.data, f.me, reading)!.per_day).toBeNull();
    const weight = f.type('Weight', [['lbs', 1]], 'measurement');
    expect(recentPace(f.store.data, f.me, weight)).toEqual({ days: 28, per_day: null, unit: 'lbs' });
  });
});

describe('the race (compareService.test, compare.integration.test)', () => {
  let f: Fam;
  let reading: string;
  const month = { period_key: '2026-12' };
  beforeEach(() => {
    setToday('2026-12-10');
    f = smallFamily();
    reading = f.type('Reading', [['pages', 1], ['chapters', 20]]);
  });

  it('adds up each person in the main unit, day by day', () => {
    const mine = f.goal(f.me, reading, month);
    const more = f.goal(f.me, reading, { ...month, unit: 'chapters' });
    const layla = f.goal(f.layla, reading, { ...month, unit: 'chapters' });
    f.goal(f.adam, reading, month);
    f.store.logAmount(f.me, mine, '2026-12-01', 10);
    f.store.logAmount(f.me, mine, '2026-12-03', 5);
    f.store.logAmount(f.me, more, '2026-12-03', 1);
    f.store.logAmount(f.layla, layla, '2026-12-02', 2);
    f.store.logAmount(f.layla, layla, '2026-12-04', 0.5);
    const race = compareGroup(f.store.data, reading, '2026-12', '2026-12-10');
    expect(race).toMatchObject({ period_key: '2026-12', season: null, start_date: '2026-12-01', end_date: '2026-12-10', days: 10 });
    expect(race.members.map((m) => [m.user.display_name, m.total, m.goal_count])).toEqual([['Layla', 50, 1], ['Me', 35, 2], ['Adam', 0, 1]]);
    expect(race.members[0].daily).toEqual([0, 40, 0, 10, 0, 0, 0, 0, 0, 0]);
    expect(race.members[1].daily.slice(0, 4)).toEqual([10, 0, 25, 0]);
  });

  it('covers a whole past month, and no days of one that has not started', () => {
    const past = f.goal(f.me, reading, { period_key: '2026-11' });
    f.store.logAmount(f.me, past, '2026-11-30', 8);
    const november = compareGroup(f.store.data, reading, '2026-11', '2026-12-10');
    expect([november.end_date, november.days, november.members[0].daily[29]]).toEqual(['2026-11-30', 30, 8]);
    f.goal(f.me, reading, { period_key: '2027-01' });
    expect(compareGroup(f.store.data, reading, '2027-01', '2026-12-10')).toMatchObject({
      start_date: '2027-01-01', end_date: '2027-01-01', days: 0, members: [{ daily: [], total: 0 }],
    });
  });

  it('rounds away float noise, and lists a unit without a rate once', () => {
    const mine = f.goal(f.me, reading, month);
    const chapters = f.goal(f.me, reading, { ...month, unit: 'chapters' });
    f.store.logAmount(f.me, mine, '2026-12-02', 0.1);
    f.store.logAmount(f.me, chapters, '2026-12-02', 0.2);
    f.store.data.types[0].units.push({ ...f.store.data.types[0].units[1], id: 'cu3', name: 'books', to_base: null });
    const books = f.goal(f.adam, reading, { ...month, unit: 'books' });
    f.store.logAmount(f.adam, books, '2026-12-02', 1);
    f.store.logAmount(f.adam, books, '2026-12-03', 1);
    const race = compareGroup(f.store.data, reading, '2026-12', '2026-12-10');
    expect(race.members.map((m) => m.daily[1])).toEqual([4.1]);
    expect(race.unconverted).toEqual([{ user: { id: f.adam, display_name: 'Adam', avatar_color: '#333333' }, unit: 'books' }]);
  });

  it('counts how readings moved, the way each goal was headed', () => {
    const weight = f.type('Weight', [['lbs', 1]], 'measurement');
    const mine = f.goal(f.me, weight, { unit: 'lbs', start_value: 200, target_value: 180, start_date: '2026-11-01', end_date: '2026-12-31' });
    const layla = f.goal(f.layla, weight, { ...month, unit: 'lbs', start_value: 170, target_value: 160 });
    f.store.logAmount(f.me, mine, '2026-11-30', 200);
    f.store.logAmount(f.me, mine, '2026-12-02', 197);
    f.store.logAmount(f.me, mine, '2026-12-02', 198); // the later one that day
    f.store.logAmount(f.me, mine, '2026-12-04', 199);
    f.store.logAmount(f.me, mine, '2026-12-06', 195); // after the day asked for
    f.store.logAmount(f.layla, layla, '2026-12-01', 172);
    expect(compareGroup(f.store.data, weight, '2026-12', '2026-12-05').members).toMatchObject([
      { user: { id: f.me }, daily: [0, 2, 0, -1, 0], total: 1 },
      { user: { id: f.layla }, daily: [-2, 0, 0, 0, 0], total: -2 },
    ]);
  });

  it('runs over a season, whatever months it touches', () => {
    const season = f.store.addSeason({ name: 'Winter', start_date: '2026-11-25', end_date: '2026-12-20' });
    const mine = f.goal(f.me, reading, { season_id: season.id });
    f.store.logAmount(f.me, mine, '2026-11-25', 3);
    f.store.logAmount(f.me, mine, '2026-12-10', 4);
    const race = compareGroup(f.store.data, reading, season, '2026-12-10');
    expect(race).toMatchObject({ period_key: null, season: { name: 'Winter' }, start_date: '2026-11-25', end_date: '2026-12-10', days: 16 });
    expect(race.members[0]).toMatchObject({ total: 7 });
    expect([race.members[0].daily[0], race.members[0].daily[15]]).toEqual([3, 4]);
  });
});

describe('what each screen lists', () => {
  it('sorts goals into running, coming up, ended and just ended', () => {
    setToday('2027-02-03');
    const f = smallFamily();
    const reading = f.type('Reading', [['pages', 1]]);
    const running = f.goal(f.me, reading, { period_key: '2027-02' });
    const upcoming = f.goal(f.me, reading, { start_date: '2027-02-10', end_date: '2027-03-10' });
    const ended = f.goal(f.me, reading, { start_date: '2027-01-20', end_date: '2027-02-02' });
    const justEnded = f.goal(f.me, reading, { start_date: '2027-01-10', end_date: '2027-01-30' });
    f.goal(f.me, reading, { period_key: '2027-01' }); // a month's result is on New month
    f.goal(f.me, reading, { start_date: '2027-01-02', end_date: '2027-01-20' }); // too long ago
    const lists = personalDashboard(f.store.data, f.me, '2027-02', '2027-02-03');
    const ids = (goals: { id: string }[] = []) => goals.map((g) => g.id);
    expect([lists.goals, lists.upcoming, lists.ended, lists.just_ended].map(ids)).toEqual([[running], [upcoming], [ended], [justEnded]]);
    const [mine] = groupDashboard(f.store.data, '2027-02', '2027-02-03').users;
    expect([ids(mine.goals), ids(mine.ended)]).toEqual([[running], [ended]]);
  });

  it("keeps a waiting goal to its owner, also in someone's big goal", () => {
    setToday('2027-02-03');
    const f = smallFamily();
    const chess = f.store.proposeType(f.me, { name: 'Chess', icon: 'star', goal_type: 'accumulation', units: [{ name: 'games' }] });
    const big = f.store.createBigGoal(f.me, {
      title: 'Beat Adam', note: '', target_date: null,
      goals: [{ user_id: f.me, category_id: chess.id, title: 'Play', target_value: 10, unit: 'games', frequency_type: 'total', period_key: '2027-02' }],
    });
    expect(personalDashboard(f.store.data, f.me, '2027-02', '2027-02-03').goals[0]).toMatchObject({
      status: 'pending', status_reason: 'new_type', big_goal: { id: big.id }, category: { units: [{ name: 'games' }] },
    });
    expect(personalDashboard(f.store.data, f.me, '2027-02', '2027-02-03', { activeOnly: true }).goals).toEqual([]);
    expect(groupDashboard(f.store.data, '2027-02', '2027-02-03').users[0].goals).toEqual([]);
    expect(bigGoals(f.store.data, f.me, f.me)[0]).toMatchObject({ goal_count: 1, goals_end_on: '2027-02-28', note: null });
    expect(bigGoals(f.store.data, f.me, f.layla)[0]).toMatchObject({ goal_count: 0, goals_end_on: null });
  });
});
