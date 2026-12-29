/*
 * Goals with their own dates, against real Postgres: which goals each read returns, what a month of
 * a longer goal counts, and the API that sets the dates.
 */
jest.mock('../../db/pool', () => {
  const { createTestPool } = jest.requireActual('../../test/db');
  return { pool: createTestPool() };
});
jest.mock('../../auth/currentMember', () => ({ getCurrentMember: jest.fn() }));

import request from 'supertest';
import { app } from '../../app';
import { pool } from '../../db/pool';
import { runMigrations } from '../../db/migrate';
import * as appClock from '../../services/appClock';
import { listGoalTypes } from '../../services/goalTypeService';
import { groupGoalProgress } from '../../services/progressSnapshot';
import { familyFinishes, goalFacts } from '../../services/notifications/facts';
import { countGoalsInPeriod } from '../../services/notifications/triggers/journeyQueries';
import { mockMember } from '../../test/auth';
import { cleanTestDb, teardownTestDb } from '../../test/db';

// Day 41 of the 90 from Jan 1 to Mar 31
const TODAY = '2027-02-10';

let groupId: string;
let meId: string;
let laylaId: string;
let reading: string;
let weight: string;

async function id(sql: string, params: unknown[] = []): Promise<string> {
  return (await pool.query(sql, params)).rows[0].id;
}

interface GoalOver {
  user?: string;
  category?: string;
  title?: string;
  start: string;
  end: string;
  target?: number;
  unit?: string;
  type?: string;
  startValue?: number | null;
  status?: string;
  season?: string | null;
  schedule?: unknown;
}

const goal = (over: GoalOver) =>
  id(
    `INSERT INTO goals (user_id, category_id, period_key, title, target_value, unit, frequency_type, goal_type, start_value, status,
                        start_date, end_date, season_id, schedule)
     VALUES ($1, $2, $3, $4, $5, $6, 'total', $7, $8, $9, $10, $11, $12, $13) RETURNING id`,
    [
      over.user ?? meId,
      over.category ?? reading,
      over.start.slice(0, 7),
      over.title ?? 'A goal',
      over.target ?? 900,
      over.unit ?? 'pages',
      over.type ?? 'accumulation',
      over.startValue ?? null,
      over.status ?? 'active',
      over.start,
      over.end,
      over.season ?? null,
      over.schedule ? JSON.stringify(over.schedule) : null,
    ],
  );

/** 900 pages from Jan 1 to Mar 31: 10 a day */
const longGoal = (over: Partial<GoalOver> = {}) => goal({ title: 'Long', start: '2027-01-01', end: '2027-03-31', ...over });
const month = (key: string, over: Partial<GoalOver> = {}) => {
  const end = new Date(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5)), 0)).toISOString().slice(0, 10);
  return goal({ title: key, start: `${key}-01`, end, ...over });
};

const log = (goalId: string, day: string, value: number) =>
  id('INSERT INTO progress_entries (goal_id, value, logged_for) VALUES ($1, $2, $3) RETURNING id', [goalId, value, day]);

const season = (group: string, name: string, start: string, end: string) =>
  id('INSERT INTO seasons (group_id, name, start_date, end_date) VALUES ($1, $2, $3, $4) RETURNING id', [group, name, start, end]);

const personal = (period = '2027-02', day = TODAY) =>
  request(app).get(`/api/dashboard/personal?period_key=${period}&reference_date=${day}`);
const titles = (goals: { title: string }[]) => goals.map((g) => g.title);

beforeAll(async () => {
  await runMigrations();
});

beforeEach(async () => {
  await cleanTestDb(pool);
  groupId = await id("INSERT INTO groups (name, invite_code) VALUES ('Family', 'dates1') RETURNING id");
  meId = await id("INSERT INTO users (group_id, display_name, role) VALUES ($1, 'Me', 'admin') RETURNING id", [groupId]);
  laylaId = await id("INSERT INTO users (group_id, display_name, sort_order) VALUES ($1, 'Layla', 1) RETURNING id", [groupId]);
  const category = async (name: string, type: string, unit: string) => {
    const cat = await id(
      "INSERT INTO categories (group_id, name, goal_type, status) VALUES ($1, $2, $3, 'approved') RETURNING id",
      [groupId, name, type],
    );
    await pool.query("INSERT INTO category_units (category_id, name, to_base, is_main, sort_order) VALUES ($1, $2, 1, TRUE, 0)", [cat, unit]);
    return cat;
  };
  reading = await category('Reading', 'accumulation', 'pages');
  weight = await category('Weight', 'measurement', 'lbs');
  mockMember({ id: meId, group_id: groupId, role: 'admin' });
  jest.spyOn(appClock, 'appToday').mockReturnValue(TODAY);
});

afterEach(() => {
  jest.restoreAllMocks();
});

afterAll(async () => {
  await teardownTestDb(pool);
});

describe('a goal that straddles months', () => {
  let long: string;

  beforeEach(async () => {
    long = await longGoal();
    await log(long, '2027-01-20', 310);
    await log(long, '2027-02-05', 70);
    await log(long, '2027-03-02', 500);
  });

  it('shows on Today with its dates, whole progress and share of the month', async () => {
    const res = await personal();
    expect(res.status).toBe(200);
    expect(res.body.goals).toHaveLength(1);
    expect(res.body.goals[0]).toMatchObject({
      start_date: '2027-01-01',
      end_date: '2027-03-31',
      period_key: '2027-01',
      schedule: null,
      season: null,
      current_value: 380,
      expected_value: 410,
      percentage: 42.22,
      on_track: false,
      // 280 planned in February, 70 logged in it
      month: { planned: 280, done: 70, percentage: 25 },
    });
    expect(res.body.goals[0].recent_entries).toHaveLength(2);
    expect(res.body.days_elapsed).toBe(10);
  });

  it('shows on the family view the same way, for every member', async () => {
    const hers = await longGoal({ user: laylaId });
    await log(hers, '2027-02-10', 90);
    const res = await request(app).get(`/api/dashboard/group?period_key=2027-02&reference_date=${TODAY}`);
    expect(res.body.users.map((u: { goals: unknown[] }) => u.goals.length)).toEqual([1, 1]);
    expect(res.body.users[1].goals[0]).toMatchObject({ day_entry_count: 1, month: { done: 90, percentage: 32.14 } });
  });

  it('lists a member\'s goals that ended this month apart on the family view', async () => {
    const done = await goal({ title: 'Done', start: '2027-02-01', end: '2027-02-08', target: 40, user: laylaId });
    await log(done, '2027-02-05', 40);
    await goal({ title: 'Last month', start: '2027-01-01', end: '2027-01-31', user: laylaId });
    await goal({ title: 'Waiting', start: '2027-02-01', end: '2027-02-05', user: laylaId, status: 'pending' });
    await goal({ title: 'Later', start: '2027-02-20', end: '2027-03-05', user: laylaId });
    const res = await request(app).get(`/api/dashboard/group?period_key=2027-02&reference_date=${TODAY}`);
    const [me, layla] = res.body.users;
    expect(titles(me.goals)).toEqual(['Long']);
    expect(me.ended).toEqual([]);
    expect(layla.goals).toEqual([]);
    expect(titles(layla.ended)).toEqual(['Done']);
    expect(layla.ended[0]).toMatchObject({ month: { percentage: 100 }, day_entry_count: 0 });
  });

  it('is in History for each month up to the current one, paced on the month\'s last day', async () => {
    expect((await request(app).get('/api/history')).body).toEqual(['2027-02', '2027-01']);

    const january = (await request(app).get('/api/history/2027-01')).body;
    expect(january).toMatchObject({ selected_day: '2027-01-31', days_elapsed: 31, upcoming: [], ended: [] });
    expect(january.goals[0]).toMatchObject({
      current_value: 310,
      expected_value: 310,
      on_track: true,
      month: { planned: 310, done: 310, percentage: 100 },
    });

    // The running month stops at today
    const february = (await request(app).get('/api/history/2027-02')).body;
    expect(february.selected_day).toBe(TODAY);
    expect(february.goals[0].current_value).toBe(380);
  });

  it('counts its share of the month in the group snapshot', async () => {
    const [snapshot] = await groupGoalProgress(groupId, '2027-02', TODAY);
    expect(snapshot).toMatchObject({ goal_id: long, percentage: 25 });
    // Nothing is planned in a month of days off, so the goal is left out of the averages
    await pool.query('UPDATE goals SET schedule = $2 WHERE id = $1', [
      long,
      JSON.stringify({ front_load: 0, weekdays: null, month_amounts: null, days_off: [{ from: '2027-02-01', to: '2027-02-28' }], phases: [] }),
    ]);
    expect(await groupGoalProgress(groupId, '2027-02', TODAY)).toEqual([]);
  });

  it('races with the entries logged inside the month', async () => {
    const res = await request(app).get(
      `/api/dashboard/group/compare?category_id=${reading}&period_key=2027-02&reference_date=${TODAY}`,
    );
    expect(res.body.members).toHaveLength(1);
    expect(res.body.members[0].total).toBe(70);
  });

  it('counts as a goal of the month everywhere a month is asked about', async () => {
    const list = await request(app).get('/api/goals?period_key=2027-02');
    expect(list.body).toEqual([expect.objectContaining({ id: long, start_date: '2027-01-01', end_date: '2027-03-31' })]);
    expect((await request(app).get('/api/goals?period_key=2027-04')).body).toEqual([]);
    const types = await listGoalTypes(groupId, '2027-03');
    expect(types.find((t) => t.id === reading)!.goals_this_month).toBe(1);
    expect(await countGoalsInPeriod(meId, '2027-02')).toBe(1);
    expect(await countGoalsInPeriod(meId, '2027-04')).toBe(0);
  });
});

describe('History and the goals export', () => {
  it('list a month planned ahead, but not the future months of a running goal', async () => {
    await goal({ title: 'running', start: '2027-01-15', end: '2027-06-30' });
    await month('2027-04');
    expect((await request(app).get('/api/history')).body).toEqual(['2027-04', '2027-02', '2027-01']);
  });

  it('export every goal that runs in the range, with its dates', async () => {
    await longGoal();
    await month('2027-04', { title: 'April' });
    const created = await request(app)
      .post('/api/manage/exports')
      .send({ files: ['goals'], range: 'custom', from: '2027-02-10', to: '2027-02-12' });
    const rows = (await request(app).get(`/api/manage/exports/${created.body.export.id}/download`)).text;
    expect(rows).toContain('Start date,End date');
    expect(rows).toContain('2027-01-01,2027-03-31');
    expect(rows).not.toContain('April');
  });
});

describe('a reading goal that began before the month', () => {
  // 158 down to 150 by Jan 31, then up to 160 by Mar 31
  let cut: string;

  beforeEach(async () => {
    cut = await longGoal({
      category: weight,
      unit: 'lbs',
      type: 'measurement',
      startValue: 158,
      target: 160,
      schedule: { front_load: 0, weekdays: null, month_amounts: null, days_off: [], phases: [{ until: '2027-01-31', reading: 150 }] },
    });
  });

  it('races from its last reading before the month, in the direction of each day', async () => {
    await log(cut, '2027-01-10', 155);
    await log(cut, '2027-01-20', 157); // the wrong way while cutting
    await log(cut, '2027-02-03', 159); // the right way while bulking
    const race = (period: string, day: string) =>
      request(app).get(`/api/dashboard/group/compare?category_id=${weight}&period_key=${period}&reference_date=${day}`);

    expect((await race('2027-01', '2027-01-31')).body.members[0].total).toBe(1);
    expect((await race('2027-02', TODAY)).body.members[0].total).toBe(2);
  });

  it("measures the month from that reading too", async () => {
    await log(cut, '2027-01-31', 150);
    await log(cut, '2027-02-08', 151);
    const [shown] = (await personal()).body.goals;
    expect(shown).toMatchObject({ current_value: 151, month: { done: 151 } });
    expect(shown.month.percentage).toBeCloseTo((1 / (shown.month.planned - 150)) * 100, 0);
  });
});

describe('upcoming and ended', () => {
  beforeEach(async () => {
    await month('2027-02');
    await goal({ title: 'starts later', start: '2027-02-20', end: '2027-03-05' });
    await goal({ title: 'next year', start: '2028-01-01', end: '2028-01-31' });
    await goal({ title: 'ended first', start: '2027-01-15', end: '2027-02-02' });
    await goal({ title: 'ended last', start: '2027-02-01', end: '2027-02-09' });
    await goal({ title: 'refused', start: '2027-02-01', end: '2027-02-09', status: 'rejected' });
    await goal({ title: 'refused, running', start: '2027-02-01', end: '2027-02-15', status: 'rejected' });
    await goal({ title: 'ended in January', start: '2027-01-01', end: '2027-01-31' });
    await goal({ title: 'one day', start: TODAY, end: TODAY });
  });

  it('splits the goals around the viewed day', async () => {
    const res = (await personal()).body;
    expect(titles(res.goals)).toEqual(['2027-02', 'refused, running', 'one day']);
    expect(titles(res.upcoming)).toEqual(['starts later', 'next year']);
    expect(titles(res.ended)).toEqual(['ended last', 'ended first']);
    expect(res.upcoming[0].month).toMatchObject({ done: 0 });
    expect(res.upcoming[1].month).toBeNull();
  });

  it('gives longer goals that ended in the week before, up to last month, apart from the month', async () => {
    await longGoal({ title: 'to the end of January', start: '2026-12-01', end: '2027-01-31' });
    await longGoal({ title: 'refused', start: '2026-12-01', end: '2027-01-31', status: 'rejected' });
    await longGoal({ title: 'a while ago', start: '2026-12-01', end: '2027-01-20' });
    const on = async (day: string) => (await personal('2027-02', day)).body;

    // "ended in January" ran for exactly that month: the New month screen says how it went
    const first = await on('2027-02-01');
    expect(titles(first.just_ended)).toEqual(['to the end of January']);
    expect(first.just_ended[0]).toMatchObject({ percentage: 0, month: null });
    expect(titles(first.ended)).toEqual([]);

    expect(titles((await on('2027-02-07')).just_ended)).toEqual(['to the end of January']);
    expect((await on('2027-02-08')).just_ended).toEqual([]);
  });

  it('says when each goal was made', async () => {
    const [first] = (await personal()).body.goals;
    expect(new Date(first.created_at).getTime()).not.toBeNaN();
  });

  it('keeps a one-month goal on screen whenever its month is', async () => {
    // Today is in February while March is on screen: the day is pinned to March 1
    await month('2027-03');
    const res = (await personal('2027-03', TODAY)).body;
    expect(titles(res.goals)).toEqual(['starts later', '2027-03']);
  });

  it('hides pending and refused goals from the rest of the family', async () => {
    mockMember({ id: laylaId, group_id: groupId, role: 'member' });
    const res = await request(app).get(`/api/dashboard/personal?user_id=${meId}&period_key=2027-02&reference_date=${TODAY}`);
    expect(titles(res.body.goals)).toEqual(['2027-02', 'one day']);
  });
});

describe('one-month goals', () => {
  it('look as before: no month share, paced over their month', async () => {
    const own = await month('2027-02', { target: 280 });
    await log(own, '2027-02-09', 50);
    const [shown] = (await personal()).body.goals;
    expect(shown).toMatchObject({ month: null, current_value: 50, expected_value: 100, percentage: 17.86, on_track: false });
    expect((await groupGoalProgress(groupId, '2027-02', TODAY))[0].percentage).toBe(17.9);
  });

  it('are the only ones carried over, and a longer goal does not stand in the way', async () => {
    const last = await month('2027-01', { title: 'January pages' });
    await longGoal();
    const carried = await request(app)
      .post('/api/goals/carry-over')
      .send({ goals: [{ from_goal_id: last, target_value: 100 }] });
    expect(carried.status).toBe(201);
    expect(carried.body[0]).toMatchObject({ start_date: '2027-02-01', end_date: '2027-02-28', season_id: null, schedule: null });
  });

  it('are not carried over from a season or from other dates', async () => {
    const id1 = await season(groupId, 'January', '2027-01-01', '2027-01-31');
    const onSeason = await month('2027-01', { season: id1 });
    const part = await goal({ start: '2027-01-02', end: '2027-01-31' });
    for (const from of [onSeason, part]) {
      const res = await request(app).post('/api/goals/carry-over').send({ goals: [{ from_goal_id: from, target_value: 1 }] });
      expect(res.status).toBe(404);
    }
    const copy = await request(app)
      .post('/api/goals/copy-from-previous')
      .send({ from_period_key: '2027-01', to_period_key: '2027-02' });
    expect(copy.body).toEqual({ copied: 0 });
  });
});

describe('notifications', () => {
  it('describe a goal over its own dates and only while it runs', async () => {
    const ramadan = await season(groupId, 'Ramadan 2027', '2027-02-08', '2027-03-09');
    await goal({ title: 'Quran', start: '2027-02-08', end: '2027-03-09', target: 300, season: ramadan });
    await longGoal();
    await goal({ title: 'later', start: '2027-02-11', end: '2027-02-20' });
    await goal({ title: 'over', start: '2027-02-01', end: '2027-02-09' });

    const facts = await goalFacts(meId, TODAY);
    expect(facts.map((f) => [f.title, f.seasonName, f.monthGoal, f.daysElapsed, f.daysLeft])).toEqual([
      ['Quran', 'Ramadan 2027', false, 3, 27],
      ['Long', null, false, 41, 49],
    ]);
    expect(await goalFacts(meId, TODAY, { oneMonthOnly: true })).toEqual([]);
  });

  it('count a finish against the whole goal', async () => {
    const hers = await longGoal({ user: laylaId, target: 100 });
    await log(hers, TODAY, 100);
    expect(await familyFinishes(groupId, TODAY, meId)).toEqual([{ userId: laylaId, displayName: 'Layla', goalTitles: ['Long'] }]);
  });
});

describe('logging', () => {
  let short: string;
  beforeEach(async () => {
    short = await goal({ start: '2027-02-08', end: '2027-02-12' });
  });
  const create = (day: string) => request(app).post('/api/progress').send({ goal_id: short, value: 1, logged_for: day });

  it('takes the first and last day of the goal and refuses the days around them', async () => {
    expect((await create('2027-02-08')).status).toBe(201);
    expect((await create('2027-02-12')).status).toBe(201);
    for (const day of ['2027-02-07', '2027-02-13']) {
      const res = await create(day);
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: 'outside_goal_dates', message: "That day is outside this goal's dates" });
    }
  });

  it('refuses moving an entry outside, but still corrects one the dates left behind', async () => {
    const entry = await log(short, '2027-02-09', 1);
    const put = (body: object) => request(app).put(`/api/progress/${entry}`).send(body);
    expect((await put({ logged_for: '2027-02-20' })).body.error).toBe('outside_goal_dates');

    await pool.query("UPDATE goals SET start_date = '2027-02-11' WHERE id = $1", [short]);
    expect((await put({ value: 5, note: 'fixed', logged_for: '2027-02-09' })).status).toBe(200);
    expect((await put({ logged_for: '2027-02-10' })).body.error).toBe('outside_goal_dates');
    expect((await put({ logged_for: '2027-02-11' })).status).toBe(200);
  });
});

describe('POST and PUT /api/goals', () => {
  const body = (over: object) => ({ category_id: reading, unit: 'pages', frequency_type: 'total', target_value: 10, ...over });
  const post = (over: object) => request(app).post('/api/goals').send(body(over));
  const put = (goalId: string, fields: object) => request(app).put(`/api/goals/${goalId}`).send(fields);

  it('takes a month, two dates or a season', async () => {
    expect((await post({ period_key: '2027-02' })).body).toMatchObject({
      period_key: '2027-02',
      start_date: '2027-02-01',
      end_date: '2027-02-28',
      season_id: null,
    });
    expect((await post({ start_date: '2027-02-08', end_date: '2027-03-09' })).body).toMatchObject({
      period_key: '2027-02',
      start_date: '2027-02-08',
      end_date: '2027-03-09',
      schedule: null,
    });
    const ramadan = await season(groupId, 'Ramadan', '2027-02-08', '2027-03-09');
    expect((await post({ season_id: ramadan })).body).toMatchObject({
      start_date: '2027-02-08',
      end_date: '2027-03-09',
      season_id: ramadan,
    });
    const [onSeason] = (await personal()).body.goals.filter((g: { season: unknown }) => g.season);
    expect(onSeason.season).toEqual({ id: ramadan, name: 'Ramadan' });
  });

  it.each([
    ['nothing', {}],
    ['a month and dates', { period_key: '2027-02', start_date: '2027-02-01', end_date: '2027-02-02' }],
    ['one date', { start_date: '2027-02-01' }],
    ['an impossible month', { period_key: '2027-13' }],
    ['an impossible day', { start_date: '2027-02-30', end_date: '2027-03-02' }],
    ['an end before the start', { start_date: '2027-02-02', end_date: '2027-02-01' }],
    ['more than five years', { start_date: '2027-01-01', end_date: '2032-01-01' }],
    ['a start before 2000', { start_date: '1999-12-31', end_date: '2000-01-02' }],
    ['an end after 2100', { start_date: '2100-12-31', end_date: '2101-01-01' }],
  ])('refuses %s', async (_name, over) => {
    expect((await post(over)).status).toBe(400);
  });

  it('takes exactly five years', async () => {
    expect((await post({ start_date: '2027-01-01', end_date: '2031-12-31' })).status).toBe(201);
  });

  it("refuses another family's season", async () => {
    const other = await id("INSERT INTO groups (name, invite_code) VALUES ('Other', 'dates2') RETURNING id");
    const theirs = await season(other, 'Ramadan', '2027-02-08', '2027-03-09');
    const res = await post({ season_id: theirs });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Unknown season');
    const mine = await month('2027-02');
    expect((await put(mine, { season_id: theirs })).body.error).toBe('Unknown season');
  });

  it('changes one date against the other, leaving the season only when the dates change', async () => {
    const ramadan = await season(groupId, 'Ramadan', '2027-02-08', '2027-03-09');
    const mine = await month('2027-02');

    expect((await put(mine, { season_id: ramadan })).body).toMatchObject({ season_id: ramadan, end_date: '2027-03-09' });
    // The same dates again change nothing
    expect((await put(mine, { start_date: '2027-02-08', end_date: '2027-03-09' })).body).toMatchObject({ season_id: ramadan });
    expect((await put(mine, { end_date: '2027-02-01' })).status).toBe(400);
    expect((await put(mine, { start_date: '2027-03-01' })).body).toMatchObject({
      period_key: '2027-03',
      start_date: '2027-03-01',
      end_date: '2027-03-09',
      season_id: null,
    });
    await put(mine, { season_id: ramadan });
    expect((await put(mine, { season_id: null })).body).toMatchObject({ season_id: null, start_date: '2027-02-08' });
    expect((await put(mine, { season_id: ramadan, end_date: '2027-03-01' })).status).toBe(400);
  });

  it("does not change another member's dates", async () => {
    const hers = await month('2027-02', { user: laylaId });
    expect((await put(hers, { end_date: '2027-03-05' })).status).toBe(404);
    expect((await put(hers, { season_id: null })).status).toBe(404);
  });
});

describe('validating the month asked for', () => {
  it.each(['2027-13', '2027-2', 'soon'])('answers 400 for %s', async (period) => {
    for (const url of [
      `/api/goals?period_key=${period}`,
      `/api/dashboard/personal?period_key=${period}`,
      `/api/dashboard/group?period_key=${period}`,
      `/api/history/${period}`,
    ]) {
      expect((await request(app).get(url)).status).toBe(400);
    }
  });
});
