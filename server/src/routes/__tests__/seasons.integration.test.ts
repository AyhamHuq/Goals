/*
 * Seasons against real Postgres: the list members see, the admin's writes, goals moving with
 * their season, and the Family race over one.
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
import { mockMember } from '../../test/auth';
import { cleanTestDb, teardownTestDb } from '../../test/db';

let groupId: string;
let otherGroupId: string;
let meId: string;
let laylaId: string;
let reading: string;
let weight: string;

async function one<T = { id: string }>(sql: string, params: unknown[] = []): Promise<T> {
  return (await pool.query(sql, params)).rows[0];
}

const RAMADAN = { name: 'Ramadan 2027', start_date: '2027-02-08', end_date: '2027-03-08' };

async function season(over: Partial<typeof RAMADAN> = {}, group = groupId): Promise<string> {
  const s = { ...RAMADAN, ...over };
  return (
    await one('INSERT INTO seasons (group_id, name, start_date, end_date) VALUES ($1, $2, $3, $4) RETURNING id', [
      group, s.name, s.start_date, s.end_date,
    ])
  ).id;
}

async function category(name: string, goalType: string, units: [string, number | null][]) {
  const c = await one(
    "INSERT INTO categories (group_id, name, goal_type, status) VALUES ($1, $2, $3, 'approved') RETURNING id",
    [groupId, name, goalType],
  );
  for (let i = 0; i < units.length; i++) {
    await pool.query(
      'INSERT INTO category_units (category_id, name, to_base, is_main, sort_order) VALUES ($1, $2, $3, $4, $5)',
      [c.id, units[i][0], units[i][1], i === 0, i],
    );
  }
  return c.id;
}

interface GoalOver {
  cat?: string;
  unit?: string;
  start?: string;
  end?: string;
  season?: string | null;
  status?: string;
  archived?: boolean;
  type?: string;
  startValue?: number | null;
  target?: number;
  schedule?: unknown;
}

async function goal(user: string, over: GoalOver = {}): Promise<string> {
  const start = over.start ?? RAMADAN.start_date;
  return (
    await one(
      `INSERT INTO goals (user_id, category_id, period_key, title, target_value, unit, frequency_type, goal_type,
                          status, is_archived, start_value, start_date, end_date, season_id, schedule)
       VALUES ($1, $2, $3, 'A goal', $4, $5, 'total', $6, $7, $8, $9, $10, $11, $12, $13) RETURNING id`,
      [
        user, over.cat ?? reading, start.slice(0, 7), over.target ?? 100, over.unit ?? 'pages',
        over.type ?? 'accumulation', over.status ?? 'active', over.archived ?? false, over.startValue ?? null,
        start, over.end ?? RAMADAN.end_date, over.season ?? null,
        over.schedule ? JSON.stringify(over.schedule) : null,
      ],
    )
  ).id;
}

async function log(goalId: string, day: string, value: number) {
  await pool.query('INSERT INTO progress_entries (goal_id, value, logged_for) VALUES ($1, $2, $3)', [goalId, value, day]);
}

const goalRow = (id: string) =>
  one<{ start_date: string; end_date: string; period_key: string; season_id: string | null; schedule: unknown }>(
    'SELECT start_date::text, end_date::text, period_key, season_id, schedule FROM goals WHERE id = $1',
    [id],
  );

const asAdmin = () => mockMember({ id: meId, group_id: groupId, role: 'admin' });
const asMember = () => mockMember({ id: meId, group_id: groupId, role: 'member' });

beforeAll(async () => {
  await runMigrations();
});

beforeEach(async () => {
  await cleanTestDb(pool);
  jest.spyOn(appClock, 'appToday').mockReturnValue('2027-02-12');
  groupId = (await one("INSERT INTO groups (name) VALUES ('G') RETURNING id")).id;
  otherGroupId = (await one("INSERT INTO groups (name) VALUES ('Other') RETURNING id")).id;
  meId = (await one("INSERT INTO users (group_id, display_name, sort_order) VALUES ($1, 'Me', 0) RETURNING id", [groupId])).id;
  laylaId = (await one("INSERT INTO users (group_id, display_name, sort_order) VALUES ($1, 'Layla', 1) RETURNING id", [groupId])).id;
  asAdmin();
  reading = await category('Reading', 'accumulation', [['pages', 1], ['chapters', 20]]);
  weight = await category('Weight', 'measurement', [['lbs', 1], ['kg', 2]]);
});

afterEach(() => {
  jest.restoreAllMocks();
});

afterAll(async () => {
  await teardownTestDb(pool);
});

describe('GET /api/seasons', () => {
  it("lists my group's seasons soonest first, with the people whose active goals use them", async () => {
    asMember();
    const ramadan = await season();
    await season({ name: 'Summer 2026', start_date: '2026-06-01', end_date: '2026-08-31' });
    await season({ name: 'Theirs' }, otherGroupId);
    await goal(meId, { season: ramadan });
    await goal(meId, { season: ramadan });
    await goal(laylaId, { season: ramadan });
    await goal(laylaId, { season: ramadan, status: 'pending' });
    await goal(laylaId, { season: ramadan, archived: true });

    const res = await request(app).get('/api/seasons');

    expect(res.status).toBe(200);
    expect(res.body.seasons).toEqual([
      { id: expect.any(String), name: 'Summer 2026', start_date: '2026-06-01', end_date: '2026-08-31', goal_count: 0, people: [] },
      {
        id: ramadan,
        ...RAMADAN,
        goal_count: 3,
        people: [
          { id: meId, display_name: 'Me', avatar_color: expect.any(String) },
          { id: laylaId, display_name: 'Layla', avatar_color: expect.any(String) },
        ],
      },
    ]);
  });

  it('names at most five people', async () => {
    const ramadan = await season();
    for (let i = 0; i < 7; i++) {
      const id = (await one('INSERT INTO users (group_id, display_name, sort_order) VALUES ($1, $2, $3) RETURNING id', [groupId, `P${i}`, 2 + i])).id;
      await goal(id, { season: ramadan });
    }

    const res = await request(app).get('/api/seasons');

    expect(res.body.seasons[0].goal_count).toBe(7);
    expect(res.body.seasons[0].people).toHaveLength(5);
  });
});

describe('POST /api/manage/seasons', () => {
  const post = (body: object) => request(app).post('/api/manage/seasons').send(body);

  it('adds a season to my group, with the name trimmed', async () => {
    const res = await post({ ...RAMADAN, name: '  Ramadan 2027  ', group_id: otherGroupId });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ id: expect.any(String), ...RAMADAN, goal_count: 0, people: [] });
    const row = await one<{ group_id: string; created_by: string }>('SELECT group_id, created_by FROM seasons');
    expect(row).toEqual({ group_id: groupId, created_by: meId });
  });

  it('is for admins only', async () => {
    asMember();
    expect((await post(RAMADAN)).status).toBe(403);
  });

  it.each([
    ['an empty name', { name: '   ' }],
    ['a name over 60 characters', { name: 'x'.repeat(61) }],
    ['a day that does not exist', { start_date: '2027-02-30' }],
    ['an end before the start', { end_date: '2027-02-07' }],
    ['more than 366 days', { start_date: '2027-01-01', end_date: '2028-01-02' }],
  ])('refuses %s', async (_label, over) => {
    const res = await post({ ...RAMADAN, ...over });
    expect(res.status).toBe(400);
  });

  it('allows a one-day season and a full leap year', async () => {
    expect((await post({ name: 'Eid', start_date: '2027-03-09', end_date: '2027-03-09' })).status).toBe(201);
    expect((await post({ name: '2028', start_date: '2028-01-01', end_date: '2028-12-31' })).status).toBe(201);
  });

  it('refuses a name the group already has, whatever the case, but not another group’s', async () => {
    await season({}, otherGroupId);
    expect((await post(RAMADAN)).status).toBe(201);

    const res = await post({ ...RAMADAN, name: 'ramadan 2027' });

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('There is already a season called ramadan 2027');
  });

  it('stops at 20 seasons', async () => {
    for (let i = 0; i < 20; i++) await season({ name: `S${i}` });

    const res = await post(RAMADAN);

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('A group can have up to 20 seasons. Remove one first.');
  });
});

describe('PUT /api/manage/seasons/:id', () => {
  const put = (id: string, body: object) => request(app).put(`/api/manage/seasons/${id}`).send(body);
  const moved = { ...RAMADAN, start_date: '2027-02-09', end_date: '2027-03-09' };

  it('moves every goal on the season, keeping its schedule and entries', async () => {
    const ramadan = await season();
    const schedule = { front_load: 0.5, weekdays: null, month_amounts: null, days_off: [{ from: '2027-02-08', to: '2027-02-08' }], phases: [] };
    const mine = await goal(meId, { season: ramadan, schedule });
    const theirs = await goal(laylaId, { season: ramadan });
    const pending = await goal(laylaId, { season: ramadan, status: 'pending' });
    const elsewhere = await goal(meId);
    await log(mine, '2027-02-08', 4);

    const res = await put(ramadan, moved);

    expect(res.status).toBe(200);
    // Pending goals are private to their owner, so they move without being counted
    expect(res.body.moved).toBe(2);
    expect(res.body.season).toMatchObject({ ...moved, goal_count: 2 });
    for (const id of [mine, theirs, pending]) {
      expect(await goalRow(id)).toMatchObject({ start_date: '2027-02-09', end_date: '2027-03-09', period_key: '2027-02', season_id: ramadan });
    }
    expect((await goalRow(mine)).schedule).toEqual(schedule);
    expect(await goalRow(elsewhere)).toMatchObject({ start_date: '2027-02-08', season_id: null });
    expect(await one<{ n: number }>('SELECT COUNT(*)::int AS n FROM progress_entries')).toEqual({ n: 1 });
  });

  it('moves a goal into another month', async () => {
    const ramadan = await season();
    const mine = await goal(meId, { season: ramadan });

    await put(ramadan, { ...RAMADAN, start_date: '2027-03-01', end_date: '2027-03-30' });

    expect((await goalRow(mine)).period_key).toBe('2027-03');
  });

  it('renames without moving anything', async () => {
    const ramadan = await season();
    await goal(meId, { season: ramadan });

    const res = await put(ramadan, { ...RAMADAN, name: 'ramadan 2027' });

    expect(res.status).toBe(200);
    expect(res.body.moved).toBe(0);
    expect(res.body.season.name).toBe('ramadan 2027');
  });

  it("answers 404 for another group's season or a bad id", async () => {
    const theirs = await season({}, otherGroupId);

    expect((await put(theirs, moved)).status).toBe(404);
    expect((await put('nope', moved)).status).toBe(404);
    expect(await one<{ d: string }>('SELECT start_date::text AS d FROM seasons WHERE id = $1', [theirs])).toEqual({ d: '2027-02-08' });
  });

  it('refuses a name another season has, and moves nothing', async () => {
    const ramadan = await season();
    await season({ name: 'Summer' });
    const mine = await goal(meId, { season: ramadan });

    const res = await put(ramadan, { ...moved, name: 'summer' });

    expect(res.status).toBe(409);
    expect((await goalRow(mine)).start_date).toBe('2027-02-08');
  });

  it('is for admins only', async () => {
    const ramadan = await season();
    asMember();
    expect((await put(ramadan, moved)).status).toBe(403);
  });
});

describe('DELETE /api/manage/seasons/:id', () => {
  const del = (id: string) => request(app).delete(`/api/manage/seasons/${id}`);

  it('leaves its goals with their dates', async () => {
    const ramadan = await season();
    const mine = await goal(meId, { season: ramadan });

    expect((await del(ramadan)).status).toBe(204);
    expect(await goalRow(mine)).toMatchObject({ start_date: '2027-02-08', end_date: '2027-03-08', season_id: null });
  });

  it("answers 404 for another group's season or a bad id, and 403 for a member", async () => {
    const theirs = await season({}, otherGroupId);
    expect((await del(theirs)).status).toBe(404);
    expect((await del('nope')).status).toBe(404);
    asMember();
    expect((await del(await season())).status).toBe(403);
  });
});

describe('GET /api/dashboard/group/compare over a season', () => {
  const compare = (query: string) => request(app).get(`/api/dashboard/group/compare?${query}`);
  const sumOf = (body: { members: { user: { id: string }; total: number }[] }, id: string) =>
    body.members.find((m) => m.user.id === id)?.total;

  it('counts everything logged in the type between its dates, whichever goal it was for', async () => {
    const ramadan = await season();
    const onSeason = await goal(meId, { season: ramadan });
    const january = await goal(meId, { start: '2027-02-01', end: '2027-02-28' });
    const march = await goal(meId, { start: '2027-03-01', end: '2027-03-31', unit: 'chapters' });
    await log(onSeason, '2027-02-08', 5);
    await log(january, '2027-02-07', 100); // before the season
    await log(january, '2027-02-10', 7);
    await log(march, '2027-03-02', 1);
    await log(march, '2027-03-09', 3); // after it
    const theirs = await goal(laylaId, { start: '2027-02-01', end: '2027-02-28' });
    await log(theirs, '2027-02-09', 2);

    const res = await compare(`category_id=${reading}&season_id=${ramadan}&reference_date=2027-04-01`);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      season: { id: ramadan, name: 'Ramadan 2027' },
      period_key: null,
      start_date: '2027-02-08',
      end_date: '2027-03-08',
      days: 29,
    });
    expect(sumOf(res.body, meId)).toBe(32);
    expect(sumOf(res.body, laylaId)).toBe(2);
    expect(res.body.members[0].daily.slice(0, 3)).toEqual([5, 0, 7]);
  });

  it('stops at the viewed day, and has no days before the season starts', async () => {
    const ramadan = await season();
    const mine = await goal(meId, { season: ramadan });
    await log(mine, '2027-02-10', 7);

    const running = await compare(`category_id=${reading}&season_id=${ramadan}`);
    expect(running.body).toMatchObject({ end_date: '2027-02-12', days: 5 });
    expect(sumOf(running.body, meId)).toBe(7);

    const before = await compare(`category_id=${reading}&season_id=${ramadan}&reference_date=2027-01-01`);
    expect(before.body).toMatchObject({ start_date: '2027-02-08', end_date: '2027-02-08', days: 0 });
    expect(before.body.members[0].daily).toEqual([]);
  });

  it('works across a year end', async () => {
    const winter = await season({ name: 'Winter', start_date: '2026-12-30', end_date: '2027-01-02' });
    const g = await goal(meId, { start: '2026-12-30', end: '2027-01-02', season: winter });
    await log(g, '2026-12-31', 1);
    await log(g, '2027-01-01', 2);

    const res = await compare(`category_id=${reading}&season_id=${winter}`);

    expect(res.body.days).toBe(4);
    expect(res.body.members[0].daily).toEqual([0, 1, 2, 0]);
  });

  it('leaves out pending and archived goals', async () => {
    const ramadan = await season();
    await log(await goal(laylaId, { status: 'pending' }), '2027-02-09', 4);
    await log(await goal(laylaId, { archived: true }), '2027-02-09', 4);

    const res = await compare(`category_id=${reading}&season_id=${ramadan}`);

    expect(res.body.members).toEqual([]);
  });

  it('takes a reading as one series across a person’s goals', async () => {
    const ramadan = await season();
    const february = await goal(meId, { cat: weight, unit: 'lbs', type: 'measurement', startValue: 160, target: 150, start: '2027-02-01', end: '2027-02-28' });
    const onSeason = await goal(meId, { cat: weight, unit: 'kg', type: 'measurement', startValue: 80, target: 75, season: ramadan });
    await log(february, '2027-02-05', 158); // where the season begins from
    await log(february, '2027-02-09', 157);
    await log(onSeason, '2027-02-11', 78); // 156 lbs
    // Layla has no earlier reading: from the start value of the goal
    const theirs = await goal(laylaId, { cat: weight, unit: 'lbs', type: 'measurement', startValue: 140, target: 130 });
    await log(theirs, '2027-02-10', 137);

    const res = await compare(`category_id=${weight}&season_id=${ramadan}`);

    expect(sumOf(res.body, meId)).toBe(2);
    expect(sumOf(res.body, laylaId)).toBe(3);
    expect(res.body.members.find((m: { user: { id: string } }) => m.user.id === meId).daily).toEqual([0, 1, 0, 1, 0]);
  });

  it('ignores a reading left from a goal that ended before the season', async () => {
    const ramadan = await season();
    await log(await goal(meId, { cat: weight, unit: 'lbs', type: 'measurement', startValue: 190, target: 150, start: '2026-01-01', end: '2026-01-31' }), '2026-01-20', 180);
    const g = await goal(meId, { cat: weight, unit: 'lbs', type: 'measurement', startValue: 160, target: 150, season: ramadan });
    await log(g, '2027-02-09', 159);

    const res = await compare(`category_id=${weight}&season_id=${ramadan}`);

    expect(sumOf(res.body, meId)).toBe(1);
  });

  it("answers 404 for another group's season and 400 for both ways at once", async () => {
    const theirs = await season({}, otherGroupId);

    expect((await compare(`category_id=${reading}&season_id=${theirs}`)).status).toBe(404);
    expect((await compare(`category_id=${reading}&season_id=nope`)).status).toBe(404);
    expect((await compare(`category_id=${reading}&season_id=${await season()}&period_key=2027-02`)).status).toBe(400);
  });
});
