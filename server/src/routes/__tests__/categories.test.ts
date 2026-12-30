import { appToday } from '../../services/appClock';
import request from 'supertest';
import { app } from '../../app';

jest.mock('../../db/pool', () => {
  const query = jest.fn();
  return { pool: { query, connect: jest.fn(async () => ({ query, release: jest.fn() })) } };
});
jest.mock('../../auth/currentMember', () => ({ getCurrentMember: jest.fn() }));
jest.mock('../../services/notifications/dispatcher', () => ({
  ...jest.requireActual('../../services/notifications/dispatcher'),
  deliver: jest.fn(),
}));

import { pool } from '../../db/pool';
import { deliver } from '../../services/notifications/dispatcher';
import { mockMember, mockNoProfile, mockSignedOut, ME_ID, MY_GROUP_ID } from '../../test/auth';

const mockQuery = pool.query as jest.Mock;
const mockPush = deliver as jest.Mock;

/** A push message of this kind with this exact body (and key, when given). */
const message = (kind: string, body: string, dedupeKey?: string) =>
  expect.objectContaining({ kind, channel: 'push', body, ...(dedupeKey ? { dedupeKey } : {}) });

const OTHER_GROUP_ID = '99999999-9999-4999-8999-999999999999';
const CAT_ID = '55555555-5555-4555-8555-555555555555';
const UNIT_ID = '66666666-6666-4666-8666-666666666666';
const PROPOSER_ID = '33333333-3333-4333-8333-333333333333';
const OTHER_ADMIN_ID = '44444444-4444-4444-8444-444444444444';

type Route = [RegExp, unknown | (() => unknown)];

/** Answers each query by matching its SQL; anything unmatched (BEGIN, COMMIT, ...) gets no rows. */
function routeQueries(...routes: Route[]): void {
  mockQuery.mockImplementation(async (sql: string) => {
    for (const [pattern, result] of routes) {
      if (pattern.test(sql)) {
        const value = typeof result === 'function' ? (result as () => unknown)() : result;
        if (value instanceof Error) throw value;
        return value;
      }
    }
    return { rows: [] };
  });
}

const calls = (pattern: RegExp) => mockQuery.mock.calls.filter((c) => pattern.test(String(c[0])));
const uniqueViolation = (constraint?: string) =>
  Object.assign(new Error('duplicate key'), { code: '23505', constraint });
const flushPush = () => new Promise((resolve) => setImmediate(resolve));

beforeEach(() => {
  mockQuery.mockReset();
  mockQuery.mockResolvedValue({ rows: [] });
  mockPush.mockReset();
  mockPush.mockResolvedValue({ outcome: 'sent' });
  mockMember();
});

const THIS_MONTH = appToday().slice(0, 7);

const unit = (over: Record<string, unknown> = {}) => ({
  id: 'u-1',
  name: 'pages',
  to_base: 1,
  is_main: true,
  sort_order: 0,
  ...over,
});

describe('authentication and roles', () => {
  const admin: Array<[string, string]> = [
    ['get', '/api/categories/requests'],
    ['post', `/api/categories/${CAT_ID}/approve`],
    ['post', `/api/categories/${CAT_ID}/reject`],
    ['post', `/api/categories/units/${UNIT_ID}/approve`],
    ['post', `/api/categories/units/${UNIT_ID}/reject`],
    ['patch', `/api/categories/${CAT_ID}`],
  ];
  const member: Array<[string, string]> = [
    ['get', '/api/categories'],
    ['post', '/api/categories'],
    ['post', `/api/categories/${CAT_ID}/units`],
  ];
  const call = (method: string, url: string) =>
    (request(app) as unknown as Record<string, (u: string) => request.Test>)[method](url);

  it.each([...member, ...admin])('%s %s answers 401 when signed out', async (method, url) => {
    mockSignedOut();
    const res = await call(method, url);
    expect(res.status).toBe(401);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it.each([...member, ...admin])('%s %s answers 403 without a profile', async (method, url) => {
    mockNoProfile();
    const res = await call(method, url);
    expect(res.status).toBe(403);
  });

  it.each(admin)('%s %s answers 403 for a plain member, touching nothing', async (method, url) => {
    mockMember({ role: 'member' });
    const res = await call(method, url).send({ name: 'x', note: 'x' });
    expect(res.status).toBe(403);
    expect(mockQuery).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
  });
});

describe('GET /api/categories', () => {
  it('returns my group approved types with goal_type, units and goals_this_month', async () => {
    const cats = [
      {
        id: 'cat-1',
        name: 'Health',
        icon: 'heart',
        sort_order: 0,
        goal_type: 'accumulation',
        units: [unit({ id: 'u-1', name: 'days' })],
        goals_this_month: 2,
      },
      {
        id: 'cat-2',
        name: 'Weight Loss',
        icon: 'scale',
        sort_order: 1,
        goal_type: 'measurement',
        units: [
          unit({ id: 'u-2', name: 'lbs' }),
          unit({ id: 'u-3', name: 'kg', to_base: 2.2, is_main: false, sort_order: 1 }),
        ],
        goals_this_month: 0,
      },
    ];
    mockQuery.mockResolvedValueOnce({ rows: cats });

    const res = await request(app).get('/api/categories');
    expect(res.status).toBe(200);
    expect(res.body).toEqual(cats);
  });

  it('scopes the query to my group, to approved types and units, and counts active goals', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await request(app).get('/api/categories');

    const [sql, params] = mockQuery.mock.calls[0];
    expect(params).toEqual([MY_GROUP_ID, `${THIS_MONTH}-01`]);
    expect(sql).toMatch(/FROM categories/);
    expect(sql).toMatch(/c\.status = 'approved'/);
    expect(sql).toMatch(/cu\.status = 'approved'/);
    expect(sql).toMatch(/is_archived/);
    expect(sql).toMatch(/g\.status = 'active'/);
    expect(sql).toMatch(/ORDER BY[\s\S]*sort_order/);
  });

  it('turns NUMERIC strings and missing units into numbers, null and []', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          id: 'cat-1',
          name: 'Swimming',
          icon: 'star',
          sort_order: 0,
          goal_type: 'accumulation',
          units: [
            unit({ name: 'laps', to_base: '1' }),
            unit({ id: 'u-2', name: 'meters', to_base: '0.04', is_main: false }),
            unit({ id: 'u-3', name: 'lengths', to_base: null, is_main: false }),
          ],
          goals_this_month: '3',
        },
        {
          id: 'cat-2',
          name: 'Gardening',
          icon: 'star',
          sort_order: 1,
          goal_type: 'accumulation',
          units: null,
          goals_this_month: 0,
        },
      ],
    });

    const res = await request(app).get('/api/categories');
    expect(res.body[0].units.map((u: { to_base: unknown }) => u.to_base)).toEqual([1, 0.04, null]);
    expect(res.body[0].goals_this_month).toBe(3);
    expect(res.body[1].units).toEqual([]);
  });

  it("ignores another group's group_id query param", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const res = await request(app).get(`/api/categories?group_id=${OTHER_GROUP_ID}`);
    expect(res.status).toBe(200);
    expect(mockQuery.mock.calls[0][1][0]).toBe(MY_GROUP_ID);
  });
});

describe('POST /api/categories (propose a goal type)', () => {
  const body = {
    name: 'Swimming',
    icon: 'wave',
    goal_type: 'accumulation',
    units: [{ name: 'laps' }, { name: 'meters', to_base: 0.04 }],
  };
  const routes = (): Route[] => [
    [
      /INSERT INTO categories/,
      {
        rows: [
          { id: CAT_ID, name: 'Swimming', icon: 'wave', sort_order: 6, goal_type: 'accumulation' },
        ],
      },
    ],
    [/INSERT INTO category_units/, () => ({ rows: [unit({ id: UNIT_ID, name: 'laps' })] })],
    [/SELECT display_name FROM users/, { rows: [{ display_name: 'Sara' }] }],
    [/role = 'admin'/, { rows: [{ id: OTHER_ADMIN_ID }] }],
  ];

  it('creates a pending type for a member and notifies the admins', async () => {
    routeQueries(...routes());
    const res = await request(app).post('/api/categories').send(body);

    expect(res.status).toBe(201);
    expect(res.body.status).toBe('pending');
    expect(res.body.category).toMatchObject({
      id: CAT_ID,
      name: 'Swimming',
      status: 'pending',
      goals_this_month: 0,
    });
    expect(res.body.category.units).toHaveLength(2);
    expect(calls(/INSERT INTO categories/)[0][1]).toEqual([
      MY_GROUP_ID,
      'Swimming',
      'wave',
      'accumulation',
      'pending',
      ME_ID,
    ]);

    await flushPush();
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith(
      OTHER_ADMIN_ID,
      message('goal_type_proposal', 'Sara suggested Swimming.'),
    );
    expect(mockPush.mock.calls[0][1].dedupeKey).toMatch(/^goal_type_proposal:[0-9a-f-]{36}$/);
  });

  it('approves it at once for an admin and sends no push', async () => {
    mockMember({ role: 'admin' });
    routeQueries(...routes());
    const res = await request(app).post('/api/categories').send(body);

    expect(res.status).toBe(201);
    expect(res.body.status).toBe('approved');
    expect(res.body.category.status).toBe('approved');
    await flushPush();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('still answers 201 when the push fails', async () => {
    routeQueries(...routes());
    mockPush.mockRejectedValue(new Error('push is down'));
    const res = await request(app).post('/api/categories').send(body);
    expect(res.status).toBe(201);
  });

  it('answers 409 when the name is taken', async () => {
    routeQueries([/INSERT INTO categories/, uniqueViolation('categories_group_name_idx')]);
    const res = await request(app).post('/api/categories').send(body);
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/already exists/);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('ignores a group_id in the body', async () => {
    routeQueries(...routes());
    await request(app)
      .post('/api/categories')
      .send({ ...body, group_id: OTHER_GROUP_ID });
    expect(calls(/INSERT INTO categories/)[0][1][0]).toBe(MY_GROUP_ID);
  });

  describe('validation', () => {
    const rejects = (label: string, patch: Record<string, unknown>) =>
      it(`answers 400: ${label}`, async () => {
        const res = await request(app)
          .post('/api/categories')
          .send({ ...body, ...patch });
        expect(res.status).toBe(400);
        expect(mockQuery).not.toHaveBeenCalled();
      });

    rejects('missing name', { name: undefined });
    rejects('blank name', { name: '   ' });
    rejects('name over 100 characters', { name: 'x'.repeat(101) });
    rejects('missing icon', { icon: undefined });
    rejects('unknown goal_type', { goal_type: 'sideways' });
    rejects('no units', { units: [] });
    rejects('more than 10 units', {
      units: Array.from({ length: 11 }, (_, i) => ({ name: `u${i}`, to_base: 2 })),
    });
    rejects('a unit without a name', { units: [{ name: 'laps' }, { name: '', to_base: 2 }] });
    rejects('a unit name over 50 characters', { units: [{ name: 'x'.repeat(51) }] });
    rejects('a second unit without a rate', { units: [{ name: 'laps' }, { name: 'meters' }] });
    rejects('a zero rate', { units: [{ name: 'laps' }, { name: 'meters', to_base: 0 }] });
    rejects('a negative rate', { units: [{ name: 'laps' }, { name: 'meters', to_base: -1 }] });
    rejects('unit names that differ only by case', {
      units: [{ name: 'laps' }, { name: 'Laps', to_base: 2 }],
    });

    it('accepts a main unit sent with any rate (the server stores 1)', async () => {
      routeQueries(...routes());
      const res = await request(app)
        .post('/api/categories')
        .send({ ...body, units: [{ name: 'laps', to_base: 7 }] });
      expect(res.status).toBe(201);
    });
  });
});

describe('POST /api/categories/:id/units (propose a unit)', () => {
  const routes = (): Route[] => [
    [/FROM categories[\s\S]*FOR UPDATE/, { rows: [{ id: CAT_ID, name: 'Quran' }] }],
    [/COUNT\(\*\)/, { rows: [{ total: 1, max_sort: 0 }] }],
    [
      /INSERT INTO category_units/,
      { rows: [unit({ id: UNIT_ID, name: 'hizb', to_base: '10', is_main: false, sort_order: 1 })] },
    ],
    [/SELECT display_name FROM users/, { rows: [{ display_name: 'Adam' }] }],
    [/role = 'admin'/, { rows: [{ id: OTHER_ADMIN_ID }] }],
  ];

  it('creates a pending unit for a member and notifies the admins', async () => {
    routeQueries(...routes());
    const res = await request(app)
      .post(`/api/categories/${CAT_ID}/units`)
      .send({ name: 'hizb', to_base: 10 });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      unit: { id: UNIT_ID, name: 'hizb', to_base: 10, is_main: false, sort_order: 1 },
      status: 'pending',
    });
    await flushPush();
    expect(mockPush).toHaveBeenCalledWith(
      OTHER_ADMIN_ID,
      message('goal_type_proposal', 'Adam wants to track Quran in hizb.'),
    );
  });

  it('approves it at once for an admin and sends no push', async () => {
    mockMember({ role: 'admin' });
    routeQueries(...routes());
    const res = await request(app)
      .post(`/api/categories/${CAT_ID}/units`)
      .send({ name: 'hizb', to_base: 10 });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('approved');
    await flushPush();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('answers 404 for another group, an unapproved type or a malformed id', async () => {
    routeQueries([/FOR UPDATE/, { rows: [] }]);
    const res = await request(app)
      .post(`/api/categories/${CAT_ID}/units`)
      .send({ name: 'hizb', to_base: 10 });
    expect(res.status).toBe(404);
    expect(calls(/FOR UPDATE/)[0][1]).toEqual([CAT_ID, MY_GROUP_ID]);

    mockQuery.mockClear();
    const bad = await request(app)
      .post('/api/categories/nope/units')
      .send({ name: 'hizb', to_base: 10 });
    expect(bad.status).toBe(404);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('answers 409 for a duplicate unit name', async () => {
    routeQueries(...routes().slice(0, 2), [
      /INSERT INTO category_units/,
      uniqueViolation('category_units_name_idx'),
    ]);
    const res = await request(app)
      .post(`/api/categories/${CAT_ID}/units`)
      .send({ name: 'hizb', to_base: 10 });
    expect(res.status).toBe(409);
  });

  it('answers 400 when the rate is missing for a type that has units', async () => {
    routeQueries(...routes());
    const res = await request(app).post(`/api/categories/${CAT_ID}/units`).send({ name: 'hizb' });
    expect(res.status).toBe(400);
    expect(calls(/INSERT/)).toHaveLength(0);
  });

  it.each([
    ['a blank name', { name: ' ', to_base: 1 }],
    ['a zero rate', { name: 'hizb', to_base: 0 }],
    ['a negative rate', { name: 'hizb', to_base: -2 }],
    ['a name over 50 characters', { name: 'x'.repeat(51), to_base: 1 }],
  ])('answers 400 for %s', async (_label, body) => {
    const res = await request(app).post(`/api/categories/${CAT_ID}/units`).send(body);
    expect(res.status).toBe(400);
    expect(mockQuery).not.toHaveBeenCalled();
  });
});

describe('GET /api/categories/requests', () => {
  it('returns the pending types and units of my group', async () => {
    mockMember({ role: 'admin' });
    routeQueries(
      [
        /FROM categories c[\s\S]*c\.status = 'pending'/,
        {
          rows: [
            {
              id: CAT_ID,
              name: 'Swimming',
              icon: 'wave',
              goal_type: 'accumulation',
              created_at: '2026-11-02T10:00:00.000Z',
              proposed_by: PROPOSER_ID,
              proposer_name: 'Sara',
              units: [unit({ name: 'laps' })],
            },
          ],
        },
      ],
      [
        /FROM category_units cu[\s\S]*cu\.status = 'pending'/,
        {
          rows: [
            {
              id: UNIT_ID,
              name: 'hizb',
              to_base: '10',
              created_at: '2026-11-01T10:00:00.000Z',
              proposed_by: PROPOSER_ID,
              proposer_name: 'Adam',
              cat_id: 'quran',
              cat_name: 'Quran',
              cat_icon: 'book',
              cat_units: [unit({ name: 'pages' })],
            },
          ],
        },
      ],
    );

    const res = await request(app).get('/api/categories/requests');
    expect(res.status).toBe(200);
    expect(res.body.types).toHaveLength(1);
    expect(res.body.types[0]).toMatchObject({
      id: CAT_ID,
      name: 'Swimming',
      proposed_by: { id: PROPOSER_ID, display_name: 'Sara' },
      waiting_goals: [],
      similar: [],
    });
    expect(res.body.units[0]).toMatchObject({
      id: UNIT_ID,
      name: 'hizb',
      to_base: 10,
      category: { id: 'quran', name: 'Quran' },
    });
    for (const c of mockQuery.mock.calls) expect(c[1]).toEqual([MY_GROUP_ID]);
  });

  it('returns empty lists when nothing waits', async () => {
    mockMember({ role: 'admin' });
    const res = await request(app).get('/api/categories/requests');
    expect(res.body).toEqual({ types: [], units: [] });
  });
});

describe('POST /api/categories/:id/approve', () => {
  const summaryRow = {
    id: CAT_ID,
    name: 'Swimming',
    icon: 'wave',
    sort_order: 6,
    goal_type: 'accumulation',
    status: 'approved',
    units: [unit({ name: 'laps' })],
    goals_this_month: 1,
  };
  const routes = (status = 'pending'): Route[] => [
    [
      /FROM categories[\s\S]*FOR UPDATE/,
      { rows: [{ id: CAT_ID, name: 'Swimming', status, proposed_by: PROPOSER_ID }] },
    ],
    [
      /SELECT id, is_main FROM category_units/,
      {
        rows: [
          { id: UNIT_ID, is_main: true },
          { id: 'u-2', is_main: false },
        ],
      },
    ],
    [/SELECT c\.id, c\.name, c\.icon/, { rows: [summaryRow] }],
  ];

  beforeEach(() => mockMember({ role: 'admin' }));

  it('approves the type, answers it and notifies the proposer', async () => {
    routeQueries(...routes());
    const res = await request(app).post(`/api/categories/${CAT_ID}/approve`).send();

    expect(res.status).toBe(200);
    expect(res.body.category).toMatchObject({
      id: CAT_ID,
      name: 'Swimming',
      goal_type: 'accumulation',
    });
    expect(res.body.category.units).toHaveLength(1);
    expect(calls(/^UPDATE goals SET status = 'active'/)).toHaveLength(1);
    await flushPush();
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith(
      PROPOSER_ID,
      message('goal_type_decision', 'Swimming was approved. You can set a goal with it now.', `goal_type_decision:${CAT_ID}:approved`),
    );
  });

  it('applies edits sent with the approval and reports the final name to the proposer', async () => {
    routeQueries(routes()[0], routes()[1], [
      /SELECT c\.id, c\.name, c\.icon/,
      { rows: [{ ...summaryRow, name: 'Pool swimming' }] },
    ]);
    const res = await request(app)
      .post(`/api/categories/${CAT_ID}/approve`)
      .send({
        name: 'Pool swimming',
        icon: 'leaf',
        units: [{ id: 'u-2', to_base: 50 }],
        add_units: [{ name: 'yards', to_base: 0.9 }],
      });

    expect(res.status).toBe(200);
    expect(calls(/^UPDATE categories SET/)[0][1]).toEqual([
      CAT_ID,
      'Pool swimming',
      'leaf',
      null,
      ME_ID,
    ]);
    expect(calls(/^UPDATE category_units SET to_base/)[0][1]).toEqual(['u-2', CAT_ID, 50]);
    await flushPush();
    expect(mockPush).toHaveBeenCalledWith(
      PROPOSER_ID,
      message('goal_type_decision', 'Pool swimming was approved. You can set a goal with it now.'),
    );
  });

  it('answers 404 for another group, a missing id or a malformed id', async () => {
    routeQueries([/FOR UPDATE/, { rows: [] }]);
    expect((await request(app).post(`/api/categories/${CAT_ID}/approve`).send()).status).toBe(404);
    expect((await request(app).post('/api/categories/nope/approve').send()).status).toBe(404);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it.each(['approved', 'rejected'])('answers 409 for a %s type', async (status) => {
    routeQueries(...routes(status));
    const res = await request(app).post(`/api/categories/${CAT_ID}/approve`).send();
    expect(res.status).toBe(409);
    await flushPush();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('answers 409 when the edited name is taken', async () => {
    routeQueries(...routes().slice(0, 2), [
      /^UPDATE categories SET/,
      uniqueViolation('categories_group_name_idx'),
    ]);
    const res = await request(app)
      .post(`/api/categories/${CAT_ID}/approve`)
      .send({ name: 'Fitness' });
    expect(res.status).toBe(409);
  });

  it('answers 400 when an edit touches the main unit rate or a foreign unit', async () => {
    routeQueries(...routes());
    const main = await request(app)
      .post(`/api/categories/${CAT_ID}/approve`)
      .send({ units: [{ id: UNIT_ID, to_base: 3 }] });
    expect(main.status).toBe(400);
    const foreign = await request(app)
      .post(`/api/categories/${CAT_ID}/approve`)
      .send({ units: [{ id: 'other', to_base: 3 }] });
    expect(foreign.status).toBe(400);
    expect(calls(/^UPDATE/)).toHaveLength(0);
  });

  it.each([
    ['a zero rate', { units: [{ id: 'u-2', to_base: 0 }] }],
    ['a negative new-unit rate', { add_units: [{ name: 'yards', to_base: -1 }] }],
    ['a new unit without a rate', { add_units: [{ name: 'yards' }] }],
    ['a blank name', { name: '  ' }],
    ['an unknown goal_type', { goal_type: 'sideways' }],
    [
      'duplicate new unit names',
      {
        add_units: [
          { name: 'yards', to_base: 1 },
          { name: 'Yards', to_base: 2 },
        ],
      },
    ],
  ])('answers 400 for %s', async (_label, body) => {
    const res = await request(app).post(`/api/categories/${CAT_ID}/approve`).send(body);
    expect(res.status).toBe(400);
    expect(mockQuery).not.toHaveBeenCalled();
  });
});

describe('POST /api/categories/:id/reject', () => {
  beforeEach(() => mockMember({ role: 'admin' }));
  const pending = [
    /FROM categories[\s\S]*FOR UPDATE/,
    { rows: [{ id: CAT_ID, name: 'Swimming', status: 'pending', proposed_by: PROPOSER_ID }] },
  ] as Route;

  it('rejects with a note, answers 204 and notifies the proposer with the note', async () => {
    routeQueries(pending);
    const res = await request(app)
      .post(`/api/categories/${CAT_ID}/reject`)
      .send({ note: 'Use Fitness' });

    expect(res.status).toBe(204);
    expect(calls(/^UPDATE categories SET status = 'rejected'/)[0][1]).toEqual([
      CAT_ID,
      ME_ID,
      'Use Fitness',
    ]);
    await flushPush();
    expect(mockPush).toHaveBeenCalledWith(
      PROPOSER_ID,
      message('goal_type_decision', "Swimming wasn't approved: Use Fitness", `goal_type_decision:${CAT_ID}:rejected`),
    );
  });

  it('works without a body or a note', async () => {
    routeQueries(pending);
    const res = await request(app).post(`/api/categories/${CAT_ID}/reject`).send();
    expect(res.status).toBe(204);
    await flushPush();
    expect(mockPush).toHaveBeenCalledWith(
      PROPOSER_ID,
      message('goal_type_decision', "Swimming wasn't approved."),
    );
  });

  it('does not push when the proposer has left', async () => {
    routeQueries([
      /FOR UPDATE/,
      { rows: [{ id: CAT_ID, name: 'Swimming', status: 'pending', proposed_by: null }] },
    ]);
    const res = await request(app).post(`/api/categories/${CAT_ID}/reject`).send();
    expect(res.status).toBe(204);
    await flushPush();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('answers 404 / 409', async () => {
    routeQueries([/FOR UPDATE/, { rows: [] }]);
    expect((await request(app).post(`/api/categories/${CAT_ID}/reject`).send()).status).toBe(404);
    expect((await request(app).post('/api/categories/nope/reject').send()).status).toBe(404);
    routeQueries([
      /FOR UPDATE/,
      { rows: [{ id: CAT_ID, name: 'x', status: 'approved', proposed_by: null }] },
    ]);
    expect((await request(app).post(`/api/categories/${CAT_ID}/reject`).send()).status).toBe(409);
  });

  it('answers 400 for a note over 300 characters', async () => {
    const res = await request(app)
      .post(`/api/categories/${CAT_ID}/reject`)
      .send({ note: 'x'.repeat(301) });
    expect(res.status).toBe(400);
    expect(mockQuery).not.toHaveBeenCalled();
  });
});

describe('POST /api/categories/units/:unitId/approve and /reject', () => {
  beforeEach(() => mockMember({ role: 'admin' }));
  const lock = (over: Record<string, unknown> = {}): Route => [
    /FOR UPDATE/,
    {
      rows: [
        {
          id: UNIT_ID,
          name: 'hizb',
          status: 'pending',
          category_id: 'quran',
          category_name: 'Quran',
          category_status: 'approved',
          proposed_by: PROPOSER_ID,
          ...over,
        },
      ],
    },
  ];
  const updated: Route = [
    /^UPDATE category_units SET/,
    { rows: [unit({ id: UNIT_ID, name: 'hizb', to_base: '10', is_main: false, sort_order: 1 })] },
  ];

  it('approves a unit, answers it and notifies the proposer', async () => {
    routeQueries(lock(), updated);
    const res = await request(app)
      .post(`/api/categories/units/${UNIT_ID}/approve`)
      .send({ to_base: 10 });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      unit: { id: UNIT_ID, name: 'hizb', to_base: 10, is_main: false, sort_order: 1 },
    });
    expect(calls(/^UPDATE category_units SET/)[0][1]).toEqual([UNIT_ID, 10, ME_ID]);
    await flushPush();
    expect(mockPush).toHaveBeenCalledWith(
      PROPOSER_ID,
      message('goal_type_decision', 'hizb was approved on Quran. You can log in it now.', `goal_type_decision:${UNIT_ID}:approved`),
    );
  });

  it('approves without a body', async () => {
    routeQueries(lock(), updated);
    const res = await request(app).post(`/api/categories/units/${UNIT_ID}/approve`).send();
    expect(res.status).toBe(200);
    expect(calls(/^UPDATE category_units SET/)[0][1][1]).toBeNull();
  });

  it('rejects a unit with a note and notifies the proposer', async () => {
    routeQueries(lock());
    const res = await request(app)
      .post(`/api/categories/units/${UNIT_ID}/reject`)
      .send({ note: 'Pages are enough' });
    expect(res.status).toBe(204);
    await flushPush();
    expect(mockPush).toHaveBeenCalledWith(
      PROPOSER_ID,
      message('goal_type_decision', "hizb wasn't approved on Quran: Pages are enough", `goal_type_decision:${UNIT_ID}:rejected`),
    );
  });

  it.each(['approve', 'reject'])(
    '%s answers 404 for another group or a malformed id',
    async (action) => {
      routeQueries([/FOR UPDATE/, { rows: [] }]);
      expect(
        (await request(app).post(`/api/categories/units/${UNIT_ID}/${action}`).send()).status,
      ).toBe(404);
      expect((await request(app).post(`/api/categories/units/nope/${action}`).send()).status).toBe(
        404,
      );
    },
  );

  it.each(['approve', 'reject'])(
    '%s answers 409 for a unit that was already decided',
    async (action) => {
      routeQueries(lock({ status: 'approved' }));
      expect(
        (await request(app).post(`/api/categories/units/${UNIT_ID}/${action}`).send()).status,
      ).toBe(409);
      await flushPush();
      expect(mockPush).not.toHaveBeenCalled();
    },
  );

  it('answers 400 for a zero rate', async () => {
    const res = await request(app)
      .post(`/api/categories/units/${UNIT_ID}/approve`)
      .send({ to_base: 0 });
    expect(res.status).toBe(400);
  });
});

describe('PATCH /api/categories/:id', () => {
  beforeEach(() => mockMember({ role: 'admin' }));
  const routes = (status = 'approved'): Route[] => [
    [
      /FROM categories[\s\S]*FOR UPDATE/,
      { rows: [{ id: CAT_ID, name: 'Swimming', status, proposed_by: null }] },
    ],
    [
      /SELECT id, is_main FROM category_units/,
      {
        rows: [
          { id: UNIT_ID, is_main: true },
          { id: 'u-2', is_main: false },
        ],
      },
    ],
    [
      /SELECT c\.id, c\.name, c\.icon/,
      {
        rows: [
          {
            id: CAT_ID,
            name: 'Pool',
            icon: 'wave',
            sort_order: 6,
            goal_type: 'accumulation',
            status: 'approved',
            units: [unit({ name: 'laps' })],
            goals_this_month: 0,
          },
        ],
      },
    ],
  ];

  it('edits an approved type and answers it', async () => {
    routeQueries(...routes());
    const res = await request(app)
      .patch(`/api/categories/${CAT_ID}`)
      .send({
        name: 'Pool',
        units: [{ id: 'u-2', to_base: 25 }],
        add_units: [{ name: 'yards', to_base: 0.9 }],
      });

    expect(res.status).toBe(200);
    expect(res.body.category).toMatchObject({ id: CAT_ID, name: 'Pool' });
    expect(calls(/^UPDATE category_units SET to_base/)[0][1]).toEqual(['u-2', CAT_ID, 25]);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('ignores a goal_type (it cannot change here)', async () => {
    routeQueries(...routes());
    const res = await request(app)
      .patch(`/api/categories/${CAT_ID}`)
      .send({ name: 'Pool', goal_type: 'measurement' });
    expect(res.status).toBe(200);
    expect(calls(/^UPDATE categories SET/)[0][1]).toEqual([CAT_ID, 'Pool', null, null]);
  });

  it('answers 400 for an empty edit', async () => {
    const res = await request(app).patch(`/api/categories/${CAT_ID}`).send({});
    expect(res.status).toBe(400);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('answers 404 for another group, a pending type or a malformed id', async () => {
    routeQueries([/FOR UPDATE/, { rows: [] }]);
    expect((await request(app).patch(`/api/categories/${CAT_ID}`).send({ name: 'x' })).status).toBe(
      404,
    );
    routeQueries(...routes('pending'));
    expect((await request(app).patch(`/api/categories/${CAT_ID}`).send({ name: 'x' })).status).toBe(
      404,
    );
    expect((await request(app).patch('/api/categories/nope').send({ name: 'x' })).status).toBe(404);
  });

  it('answers 409 when the name is taken and 400 for a main-unit rate change', async () => {
    routeQueries(...routes().slice(0, 2), [
      /^UPDATE categories SET/,
      uniqueViolation('categories_group_name_idx'),
    ]);
    expect(
      (await request(app).patch(`/api/categories/${CAT_ID}`).send({ name: 'Fitness' })).status,
    ).toBe(409);

    routeQueries(...routes());
    const res = await request(app)
      .patch(`/api/categories/${CAT_ID}`)
      .send({ units: [{ id: UNIT_ID, to_base: 2 }] });
    expect(res.status).toBe(400);
  });
});
