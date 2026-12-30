/*
 * Big goals against real Postgres: the API, who may read and change them, the smaller goals that
 * belong to one, and that they count for nothing in pace, streaks or reminders.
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
import { getPersonalDashboard } from '../../services/dashboardService';
import { goalFacts } from '../../services/notifications/facts';
import { mockMember } from '../../test/auth';
import { cleanTestDb, teardownTestDb } from '../../test/db';

const TODAY = '2027-02-10';

let groupId: string;
let meId: string;
let laylaId: string;
let strangerId: string;
let reading: string;

async function id(sql: string, params: unknown[] = []): Promise<string> {
  return (await pool.query(sql, params)).rows[0].id;
}

const addUser = (group: string, name: string) =>
  id('INSERT INTO users (group_id, display_name) VALUES ($1, $2) RETURNING id', [group, name]);

interface GoalOver {
  user?: string;
  title?: string;
  start?: string;
  end?: string;
  status?: string;
  big?: string | null;
}

const goal = (over: GoalOver = {}) =>
  id(
    `INSERT INTO goals (user_id, category_id, period_key, title, target_value, unit, frequency_type, status, start_date, end_date, big_goal_id)
     VALUES ($1, $2, $3, $4, 900, 'pages', 'total', $5, $6, $7, $8) RETURNING id`,
    [
      over.user ?? meId,
      reading,
      (over.start ?? '2027-01-01').slice(0, 7),
      over.title ?? 'A goal',
      over.status ?? 'active',
      over.start ?? '2027-01-01',
      over.end ?? '2027-03-31',
      over.big ?? null,
    ],
  );

const big = (title = 'Run a sub-20 5K', user = meId, achieved: string | null = null) =>
  id('INSERT INTO big_goals (user_id, title, achieved_on) VALUES ($1, $2, $3) RETURNING id', [user, title, achieved]);

const signIn = (user = meId, group = groupId) => mockMember({ id: user, group_id: group });

const smaller = (over: Record<string, unknown> = {}) => ({
  category_id: reading,
  title: 'Smaller',
  target_value: 100,
  unit: 'pages',
  frequency_type: 'total',
  start_date: '2027-02-10',
  end_date: '2027-05-31',
  ...over,
});

const count = async (table: 'goals' | 'big_goals') =>
  Number((await pool.query(`SELECT COUNT(*) AS n FROM ${table}`)).rows[0].n);

beforeAll(async () => {
  await runMigrations();
});

beforeEach(async () => {
  await cleanTestDb(pool);
  groupId = await id("INSERT INTO groups (name) VALUES ('Family') RETURNING id");
  meId = await addUser(groupId, 'Omar');
  laylaId = await addUser(groupId, 'Layla');
  strangerId = await addUser(await id("INSERT INTO groups (name) VALUES ('Others') RETURNING id"), 'Sam');
  reading = await id("INSERT INTO categories (group_id, name) VALUES ($1, 'Reading') RETURNING id", [groupId]);
  await pool.query(
    "INSERT INTO category_units (category_id, name, to_base, is_main) VALUES ($1, 'pages', 1, TRUE)",
    [reading],
  );
  jest.spyOn(appClock, 'appToday').mockReturnValue(TODAY);
  signIn();
});

afterEach(() => {
  jest.restoreAllMocks();
});

afterAll(async () => {
  await cleanTestDb(pool);
  await teardownTestDb(pool);
});

describe('POST /api/big-goals', () => {
  it('creates a big goal with nothing to log', async () => {
    const res = await request(app)
      .post('/api/big-goals')
      .send({ title: '  Memorise Surah Al-Kahf ', note: 'So I can recite it', target_date: '2027-05-31' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      user_id: meId,
      title: 'Memorise Surah Al-Kahf',
      note: 'So I can recite it',
      target_date: '2027-05-31',
      achieved_on: null,
      goal_count: 0,
    });
  });

  it('creates the smaller goals with it, checked and saved as POST /api/goals would', async () => {
    const res = await request(app)
      .post('/api/big-goals')
      .send({ title: 'Read more', goals: [smaller(), smaller({ title: 'Second' })] });
    expect(res.status).toBe(201);
    expect(res.body.goal_count).toBe(2);
    expect(res.body.goals_end_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const { rows } = await pool.query(
      'SELECT user_id, big_goal_id, status, period_key, end_date::text FROM goals',
    );
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row).toEqual({
        user_id: meId,
        big_goal_id: res.body.id,
        status: 'active',
        period_key: '2027-02',
        end_date: '2027-05-31',
      });
    }
  });

  it.each([
    ['a type that is not mine', { category_id: '00000000-0000-4000-8000-000000000000' }, 'Unknown category'],
    ['a unit the type does not have', { unit: 'laps' }, 'Unknown unit for this goal type'],
    ['dates back to front', { end_date: '2027-01-01' }, undefined],
  ])('creates nothing at all when a smaller goal has %s', async (_name, over, message) => {
    const res = await request(app)
      .post('/api/big-goals')
      .send({ title: 'Read more', goals: [smaller(), smaller(over)] });
    expect(res.status).toBe(400);
    if (message) expect(res.body.error).toBe(message);
    expect(await count('big_goals')).toBe(0);
    expect(await count('goals')).toBe(0);
  });

  it.each([
    ['no title', {}],
    ['a blank title', { title: '   ' }],
    ['a title over 120', { title: 'x'.repeat(121) }],
    ['a note over 300', { title: 'T', note: 'x'.repeat(301) }],
    ['a day that is not one', { title: 'T', target_date: '2027-02-30' }],
  ])('refuses %s', async (_name, body) => {
    expect((await request(app).post('/api/big-goals').send(body)).status).toBe(400);
    expect(await count('big_goals')).toBe(0);
  });

  it('holds 20 unachieved per person; achieved ones and other people do not count', async () => {
    for (let i = 0; i < 19; i++) await big(`B${i}`);
    await big('Done', meId, '2027-01-01');
    await big('Hers', laylaId);
    expect((await request(app).post('/api/big-goals').send({ title: 'Twentieth' })).status).toBe(201);
    const res = await request(app).post('/api/big-goals').send({ title: 'One too many' });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/20 big goals/);
  });
});

describe('GET /api/big-goals', () => {
  it('lists mine oldest first, with how many smaller goals each has', async () => {
    const run = await big('Run');
    await big('Keep');
    await big('Hers', laylaId);
    await goal({ big: run });
    await goal({ big: run, status: 'pending' });
    const res = await request(app).get('/api/big-goals');
    expect(res.status).toBe(200);
    expect(res.body.map((b: { title: string; goal_count: number }) => [b.title, b.goal_count])).toEqual([
      ['Run', 2],
      ['Keep', 0],
    ]);
  });

  it("shows someone in my group theirs, counting only active smaller goals", async () => {
    const hers = await big('Hers', laylaId);
    await goal({ user: laylaId, big: hers });
    await goal({ user: laylaId, big: hers, status: 'pending' });
    const res = await request(app).get(`/api/big-goals?user_id=${laylaId}`);
    expect(res.body).toEqual([expect.objectContaining({ title: 'Hers', goal_count: 1 })]);
  });

  it('answers 404 for someone outside my group, and for their big goal', async () => {
    const theirs = await big('Theirs', strangerId);
    expect((await request(app).get(`/api/big-goals?user_id=${strangerId}`)).status).toBe(404);
    expect((await request(app).get(`/api/big-goals/${theirs}`)).status).toBe(404);
    expect((await request(app).get('/api/big-goals/nonsense')).status).toBe(404);
  });
});

describe('GET /api/big-goals/:id', () => {
  it('gives running, upcoming and ended smaller goals as dashboard goals on the day asked for', async () => {
    const run = await big();
    const running = await goal({ title: 'Running', big: run });
    await goal({ title: 'Later', start: '2027-04-01', end: '2027-04-30', big: run });
    await goal({ title: 'Over', start: '2026-12-01', end: '2026-12-31', big: run });
    await goal({ title: 'Waiting', status: 'pending', big: run });
    await goal({ title: 'Unrelated' });
    await pool.query("INSERT INTO progress_entries (goal_id, value, logged_for) VALUES ($1, 100, '2027-02-10')", [running]);

    const res = await request(app).get(`/api/big-goals/${run}?day=2027-02-10`);
    expect(res.status).toBe(200);
    expect(res.body.title).toBe('Run a sub-20 5K');
    expect(res.body.goals.map((g: { title: string }) => g.title)).toEqual(['Running', 'Later', 'Over', 'Waiting']);
    expect(res.body.goals[0]).toMatchObject({
      big_goal: { id: run, title: 'Run a sub-20 5K' },
      current_value: 100,
      day_entry_count: 1,
      start_date: '2027-01-01',
      end_date: '2027-03-31',
    });
  });

  it("shows only the active smaller goals of someone else's", async () => {
    const hers = await big('Hers', laylaId);
    await goal({ user: laylaId, title: 'Active', big: hers });
    await goal({ user: laylaId, title: 'Waiting', status: 'pending', big: hers });
    const res = await request(app).get(`/api/big-goals/${hers}`);
    expect(res.body.goals.map((g: { title: string }) => g.title)).toEqual(['Active']);
  });

  it('refuses a day that is not one', async () => {
    expect((await request(app).get(`/api/big-goals/${await big()}?day=soon`)).status).toBe(400);
  });
});

describe('PUT /api/big-goals/:id', () => {
  it('changes what is sent and leaves the rest', async () => {
    const run = await big();
    const res = await request(app).put(`/api/big-goals/${run}`).send({ note: 'Before summer', target_date: '2027-05-31' });
    expect(res.body).toMatchObject({ title: 'Run a sub-20 5K', note: 'Before summer', target_date: '2027-05-31' });
    const cleared = await request(app).put(`/api/big-goals/${run}`).send({ note: null, target_date: null });
    expect(cleared.body).toMatchObject({ note: null, target_date: null });
  });

  it('marks it achieved on a day up to today, and undoes that', async () => {
    const run = await big();
    const done = await request(app).put(`/api/big-goals/${run}`).send({ achieved_on: TODAY });
    expect(done.body.achieved_on).toBe(TODAY);
    const undone = await request(app).put(`/api/big-goals/${run}`).send({ achieved_on: null });
    expect(undone.body.achieved_on).toBeNull();
  });

  it('refuses a day in the future, taken on the member’s own clock', async () => {
    const run = await big();
    const tomorrow = await request(app).put(`/api/big-goals/${run}`).send({ achieved_on: '2027-02-11' });
    expect(tomorrow.status).toBe(400);
    jest.spyOn(appClock, 'appToday').mockImplementation((_now, zone) => (zone === 'Asia/Tokyo' ? '2027-02-11' : TODAY));
    await pool.query("UPDATE users SET timezone = 'Asia/Tokyo' WHERE id = $1", [meId]);
    const there = await request(app).put(`/api/big-goals/${run}`).send({ achieved_on: '2027-02-11' });
    expect(there.status).toBe(200);
  });

  it('does not undo past the limit of 20', async () => {
    const done = await big('Done', meId, '2027-01-01');
    for (let i = 0; i < 20; i++) await big(`B${i}`);
    expect((await request(app).put(`/api/big-goals/${done}`).send({ achieved_on: null })).status).toBe(409);
  });

  it('is for the owner only, and needs something to change', async () => {
    const hers = await big('Hers', laylaId);
    expect((await request(app).put(`/api/big-goals/${hers}`).send({ title: 'Mine now' })).status).toBe(404);
    expect((await request(app).delete(`/api/big-goals/${hers}`)).status).toBe(404);
    expect((await request(app).put(`/api/big-goals/${await big()}`).send({})).status).toBe(400);
    expect((await pool.query('SELECT title FROM big_goals WHERE id = $1', [hers])).rows[0].title).toBe('Hers');
  });
});

describe('DELETE /api/big-goals/:id', () => {
  it('keeps the smaller goals', async () => {
    const run = await big();
    const kept = await goal({ big: run });
    expect((await request(app).delete(`/api/big-goals/${run}`)).status).toBe(204);
    expect((await pool.query('SELECT id, big_goal_id FROM goals')).rows).toEqual([{ id: kept, big_goal_id: null }]);
  });
});

describe('goals and big goals', () => {
  it('takes my big goal on create and update, and takes a goal off it with null', async () => {
    const run = await big();
    const created = await request(app).post('/api/goals').send(smaller({ big_goal_id: run }));
    expect(created.status).toBe(201);
    expect(created.body.big_goal_id).toBe(run);
    const off = await request(app).put(`/api/goals/${created.body.id}`).send({ big_goal_id: null });
    expect(off.body.big_goal_id).toBeNull();
    const on = await request(app).put(`/api/goals/${created.body.id}`).send({ big_goal_id: run });
    expect(on.body.big_goal_id).toBe(run);
  });

  it.each(['another member', 'nobody'])("refuses the big goal of %s", async (whose) => {
    const other = whose === 'nobody' ? '00000000-0000-4000-8000-000000000000' : await big('Hers', laylaId);
    const created = await request(app).post('/api/goals').send(smaller({ big_goal_id: other }));
    expect(created.status).toBe(400);
    expect(created.body.error).toBe('Unknown big goal');
    const mine = await goal();
    expect((await request(app).put(`/api/goals/${mine}`).send({ big_goal_id: other })).status).toBe(400);
    expect((await pool.query('SELECT big_goal_id FROM goals')).rows).toEqual([{ big_goal_id: null }]);
  });

  it('names the big goal on every dashboard', async () => {
    const run = await big();
    await goal({ big: run });
    const personal = await request(app).get(`/api/dashboard/personal?period_key=2027-02&reference_date=${TODAY}`);
    expect(personal.body.goals[0].big_goal).toEqual({ id: run, title: 'Run a sub-20 5K' });
    const group = await request(app).get(`/api/dashboard/group?period_key=2027-02&reference_date=${TODAY}`);
    const mine = group.body.users.find((u: { user: { id: string } }) => u.user.id === meId);
    expect(mine.goals[0].big_goal).toEqual({ id: run, title: 'Run a sub-20 5K' });
  });

  describe.each([
    ['copy-from-previous', (ids: string[]) => ({ path: '/api/goals/copy-from-previous', body: { from_period_key: '2027-01', to_period_key: '2027-02' }, ids })],
    ['carry-over', (ids: string[]) => ({ path: '/api/goals/carry-over', body: { goals: ids.map((i) => ({ from_goal_id: i, target_value: 50 })) }, ids })],
  ])('%s', (_name, call) => {
    it('keeps the big goal unless it is achieved', async () => {
      const open = await big('Open');
      const done = await big('Done', meId, '2027-01-20');
      const month = { start: '2027-01-01', end: '2027-01-31' };
      const ids = [await goal({ ...month, title: 'open', big: open }), await goal({ ...month, title: 'done', big: done })];
      const { path, body } = call(ids);
      expect((await request(app).post(path).send(body)).status).toBe(201);
      const { rows } = await pool.query(
        "SELECT title, big_goal_id FROM goals WHERE period_key = '2027-02' ORDER BY title",
      );
      expect(rows).toEqual([
        { title: 'done', big_goal_id: null },
        { title: 'open', big_goal_id: open },
      ]);
    });
  });
});

describe('a big goal counts for nothing by itself', () => {
  const snapshot = async () => {
    const dashboard = await getPersonalDashboard(meId, '2027-02', new Date(`${TODAY}T00:00:00Z`));
    const facts = await goalFacts(meId, TODAY);
    return {
      streak: dashboard.streak,
      goals: dashboard.goals.map(({ big_goal: _big, ...rest }) => rest),
      upcoming: dashboard.upcoming,
      facts,
    };
  };

  it('leaves the dashboard, streak and reminder facts exactly as they were', async () => {
    const run = await goal();
    await pool.query("INSERT INTO progress_entries (goal_id, value, logged_for) VALUES ($1, 100, '2027-02-09')", [run]);
    const before = await snapshot();

    const kept = await big('Keep');
    await big('Done', meId, TODAY);
    expect(await snapshot()).toEqual(before);

    await pool.query('UPDATE goals SET big_goal_id = $1', [kept]);
    expect(await snapshot()).toEqual(before);
  });
});
