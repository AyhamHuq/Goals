jest.mock('../../db/pool', () => {
  const query = jest.fn();
  return { pool: { query, connect: jest.fn(async () => ({ query, release: jest.fn() })) } };
});

import { pool } from '../../db/pool';
import {
  approveGoalType,
  approveUnit,
  listGoalTypes,
  listRequests,
  proposeGoalType,
  proposeUnit,
  rejectGoalType,
  rejectUnit,
  resolveGoalType,
  updateGoalType,
} from '../goalTypeService';

const mockQuery = pool.query as jest.Mock;

const GROUP_ID = '22222222-2222-4222-8222-222222222222';
const ADMIN = {
  id: '11111111-1111-4111-8111-111111111111',
  group_id: GROUP_ID,
  role: 'admin' as const,
};
const MEMBER = {
  id: '33333333-3333-4333-8333-333333333333',
  group_id: GROUP_ID,
  role: 'member' as const,
};
const TEAMMATE = '88888888-8888-4888-8888-888888888888';
const OTHER_ADMIN_ID = '44444444-4444-4444-8444-444444444444';
const CAT_ID = '55555555-5555-4555-8555-555555555555';
const UNIT_ID = '66666666-6666-4666-8666-666666666666';
const UNIT_2_ID = '77777777-7777-4777-8777-777777777777';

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

const unit = (over: Record<string, unknown> = {}) => ({
  id: UNIT_ID,
  name: 'laps',
  to_base: '1',
  is_main: true,
  sort_order: 0,
  ...over,
});

beforeEach(() => {
  mockQuery.mockReset();
  mockQuery.mockResolvedValue({ rows: [] });
});

describe('listGoalTypes', () => {
  it('returns my approved types, counting only active goals, with numbers parsed', async () => {
    routeQueries([
      /FROM categories c/,
      {
        rows: [
          {
            id: CAT_ID,
            name: 'Swimming',
            icon: 'wave',
            sort_order: 0,
            goal_type: 'accumulation',
            units: [
              unit(),
              unit({
                id: UNIT_2_ID,
                name: 'meters',
                to_base: '0.04',
                is_main: false,
                sort_order: 1,
              }),
            ],
            goals_this_month: '3',
          },
        ],
      },
    ]);

    const types = await listGoalTypes(GROUP_ID, '2026-11');
    expect(types[0].units.map((u) => u.to_base)).toEqual([1, 0.04]);
    expect(types[0].goals_this_month).toBe(3);

    const [sql, params] = mockQuery.mock.calls[0];
    expect(params).toEqual([GROUP_ID, '2026-11-01']);
    expect(sql).toMatch(/c\.status = 'approved'/);
    expect(sql).toMatch(/cu\.status = 'approved'/);
    expect(sql).toMatch(/g\.status = 'active'/);
  });
});

describe('proposeGoalType', () => {
  const input = {
    name: 'Swimming',
    icon: 'wave',
    goal_type: 'accumulation' as const,
    units: [{ name: 'laps' }, { name: 'meters', to_base: 0.04 }],
  };

  const happyRoutes = (): Route[] => [
    [
      /INSERT INTO categories/,
      {
        rows: [
          {
            id: CAT_ID,
            name: 'Swimming',
            icon: 'wave',
            sort_order: 6,
            goal_type: 'accumulation',
            status: 'pending',
          },
        ],
      },
    ],
    [/INSERT INTO category_units/, () => ({ rows: [unit()] })],
    [/SELECT display_name FROM users/, { rows: [{ display_name: 'Sara' }] }],
    [/role = 'admin'/, { rows: [{ id: ADMIN.id }, { id: OTHER_ADMIN_ID }] }],
  ];

  it('makes a member proposal pending and returns the admins to notify', async () => {
    routeQueries(...happyRoutes());
    const result = await proposeGoalType(MEMBER, input);

    expect(result.status).toBe('ok');
    if (result.status !== 'ok') return;
    expect(result.category.status).toBe('pending');
    expect(result.category.name).toBe('Swimming');
    expect(result.admin_ids).toEqual([ADMIN.id, OTHER_ADMIN_ID]);
    expect(result.proposer_name).toBe('Sara');

    expect(calls(/INSERT INTO categories/)[0][1]).toEqual([
      GROUP_ID,
      'Swimming',
      'wave',
      'accumulation',
      'pending',
      MEMBER.id,
    ]);
  });

  it('approves an admin proposal on the spot and notifies nobody', async () => {
    routeQueries(...happyRoutes());
    const result = await proposeGoalType(ADMIN, input);

    expect(result.status).toBe('ok');
    if (result.status !== 'ok') return;
    expect(result.category.status).toBe('approved');
    expect(result.admin_ids).toEqual([]);
    expect(calls(/INSERT INTO categories/)[0][1][4]).toBe('approved');
    expect(calls(/INSERT INTO category_units/).every((c) => c[1].includes('approved'))).toBe(true);
  });

  it('inserts the first unit as the main unit (rate 1) and ignores the rate it was sent', async () => {
    routeQueries(...happyRoutes());
    await proposeGoalType(MEMBER, {
      ...input,
      units: [
        { name: 'laps', to_base: 9 },
        { name: 'meters', to_base: 0.04 },
      ],
    });

    const inserts = calls(/INSERT INTO category_units/).map((c) => c[1]);
    expect(inserts).toHaveLength(2);
    // [category_id, name, to_base, is_main, sort_order, status, proposed_by]
    expect(inserts[0]).toEqual([CAT_ID, 'laps', 1, true, 0, 'pending', MEMBER.id]);
    expect(inserts[1]).toEqual([CAT_ID, 'meters', 0.04, false, 1, 'pending', MEMBER.id]);
  });

  it('answers duplicate and rolls back when the name is taken', async () => {
    routeQueries([/INSERT INTO categories/, uniqueViolation('categories_group_name_idx')]);
    await expect(proposeGoalType(MEMBER, input)).resolves.toEqual({ status: 'duplicate' });
    expect(calls(/ROLLBACK/)).toHaveLength(1);
    expect(calls(/COMMIT/)).toHaveLength(0);
  });

  it('rethrows other database errors', async () => {
    routeQueries([/INSERT INTO categories/, new Error('connection lost')]);
    await expect(proposeGoalType(MEMBER, input)).rejects.toThrow('connection lost');
  });
});

describe('proposeUnit', () => {
  const typeRow = { rows: [{ id: CAT_ID, name: 'Swimming' }] };
  const routes = (over: { counts?: { total: number; max_sort: number } } = {}): Route[] => [
    [/FROM categories[\s\S]*FOR UPDATE/, typeRow],
    [/COUNT\(\*\)/, { rows: [over.counts ?? { total: 1, max_sort: 0 }] }],
    [
      /INSERT INTO category_units/,
      {
        rows: [
          unit({ id: UNIT_2_ID, name: 'meters', to_base: '0.04', is_main: false, sort_order: 1 }),
        ],
      },
    ],
    [/SELECT display_name FROM users/, { rows: [{ display_name: 'Sara' }] }],
    [/role = 'admin'/, { rows: [{ id: ADMIN.id }] }],
  ];

  it('makes a member proposal pending, with the admins to notify', async () => {
    routeQueries(...routes());
    const result = await proposeUnit(MEMBER, CAT_ID, { name: 'meters', to_base: 0.04 });

    expect(result).toMatchObject({
      status: 'ok',
      unit_status: 'pending',
      category_name: 'Swimming',
      admin_ids: [ADMIN.id],
      proposer_name: 'Sara',
    });
    if (result.status !== 'ok') return;
    expect(result.unit).toEqual({
      id: UNIT_2_ID,
      name: 'meters',
      to_base: 0.04,
      is_main: false,
      sort_order: 1,
    });
    // [category_id, name, to_base, is_main, sort_order, status, proposed_by]
    expect(calls(/INSERT INTO category_units/)[0][1]).toEqual([
      CAT_ID,
      'meters',
      0.04,
      false,
      1,
      'pending',
      MEMBER.id,
    ]);
  });

  it('approves an admin proposal on the spot', async () => {
    routeQueries(...routes());
    const result = await proposeUnit(ADMIN, CAT_ID, { name: 'meters', to_base: 0.04 });
    expect(result).toMatchObject({ status: 'ok', unit_status: 'approved', admin_ids: [] });
  });

  it('only accepts types of my group that are approved', async () => {
    routeQueries([/FROM categories[\s\S]*FOR UPDATE/, { rows: [] }]);
    await expect(proposeUnit(MEMBER, CAT_ID, { name: 'meters', to_base: 0.04 })).resolves.toEqual({
      status: 'not_found',
    });
    const [sql, params] = calls(/FROM categories[\s\S]*FOR UPDATE/)[0];
    expect(sql).toMatch(/status = 'approved'/);
    expect(params).toEqual([CAT_ID, GROUP_ID]);
    expect(calls(/INSERT/)).toHaveLength(0);
  });

  it('answers not_found for a malformed id without touching the database', async () => {
    await expect(proposeUnit(MEMBER, 'nope', { name: 'meters', to_base: 1 })).resolves.toEqual({
      status: 'not_found',
    });
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('requires a rate when the type already has units', async () => {
    routeQueries(...routes());
    await expect(proposeUnit(MEMBER, CAT_ID, { name: 'meters' })).resolves.toEqual({
      status: 'rate_required',
    });
    expect(calls(/INSERT/)).toHaveLength(0);
  });

  it('makes the first unit of a type without units its main unit (rate 1), even when sent a rate', async () => {
    routeQueries(...routes({ counts: { total: 0, max_sort: -1 } }));
    await proposeUnit(MEMBER, CAT_ID, { name: 'laps', to_base: 5 });
    expect(calls(/INSERT INTO category_units/)[0][1]).toEqual([
      CAT_ID,
      'laps',
      1,
      true,
      0,
      'pending',
      MEMBER.id,
    ]);

    mockQuery.mockClear();
    routeQueries(...routes({ counts: { total: 0, max_sort: -1 } }));
    await proposeUnit(MEMBER, CAT_ID, { name: 'laps' }); // no rate needed either
    expect(calls(/INSERT INTO category_units/)).toHaveLength(1);
  });

  it('answers duplicate when the unit name is taken', async () => {
    routeQueries(...routes());
    routeQueries(...routes().slice(0, 2), [
      /INSERT INTO category_units/,
      uniqueViolation('category_units_name_idx'),
    ]);
    await expect(proposeUnit(MEMBER, CAT_ID, { name: 'meters', to_base: 1 })).resolves.toEqual({
      status: 'duplicate',
    });
    expect(calls(/ROLLBACK/)).toHaveLength(1);
  });
});

describe('listRequests', () => {
  const pendingType = {
    id: CAT_ID,
    name: 'Open water swimming',
    icon: 'wave',
    goal_type: 'accumulation',
    created_at: new Date('2026-11-02T10:00:00Z'),
    proposed_by: MEMBER.id,
    proposer_name: 'Sara',
    units: [
      unit({ name: 'laps' }),
      unit({ id: UNIT_2_ID, name: 'meters', to_base: '0.04', is_main: false, sort_order: 1 }),
    ],
  };
  const pendingUnit = {
    id: UNIT_2_ID,
    name: 'hizb',
    to_base: '10',
    created_at: new Date('2026-11-01T10:00:00Z'),
    proposed_by: MEMBER.id,
    proposer_name: 'Adam',
    cat_id: 'quran-cat',
    cat_name: 'Quran',
    cat_icon: 'book',
    cat_units: [unit({ id: 'qu-1', name: 'pages' })],
  };

  it('lists pending types and units, oldest first, with their waiting goals', async () => {
    routeQueries(
      [/FROM categories c[\s\S]*c\.status = 'pending'/, { rows: [pendingType] }],
      [/FROM category_units cu[\s\S]*cu\.status = 'pending'/, { rows: [pendingUnit] }],
      [
        /FROM goals g[\s\S]*g\.status = 'pending'/,
        {
          rows: [
            {
              id: 'g1',
              title: 'Swim 40 laps',
              unit: 'laps',
              target_value: '40.00',
              category_id: CAT_ID,
              owner_id: MEMBER.id,
              owner_name: 'Sara',
            },
            {
              id: 'g2',
              title: '',
              unit: 'HIZB',
              target_value: '3',
              category_id: 'quran-cat',
              owner_id: 'u-2',
              owner_name: 'Adam',
            },
            {
              id: 'g3',
              title: 'Other',
              unit: 'pages',
              target_value: '5',
              category_id: 'quran-cat',
              owner_id: 'u-2',
              owner_name: 'Adam',
            },
          ],
        },
      ],
      [/FROM categories c[\s\S]*c\.status = 'approved'/, { rows: [] }],
    );

    const { types, units } = await listRequests(GROUP_ID);

    expect(types).toHaveLength(1);
    expect(types[0]).toMatchObject({
      id: CAT_ID,
      name: 'Open water swimming',
      goal_type: 'accumulation',
      proposed_by: { id: MEMBER.id, display_name: 'Sara' },
      waiting_goals: [
        {
          id: 'g1',
          title: 'Swim 40 laps',
          unit: 'laps',
          target_value: 40,
          owner: { id: MEMBER.id, display_name: 'Sara' },
        },
      ],
    });
    expect(types[0].units.map((u) => u.name)).toEqual(['laps', 'meters']);

    expect(units).toHaveLength(1);
    expect(units[0]).toMatchObject({
      id: UNIT_2_ID,
      name: 'hizb',
      to_base: 10,
      category: { id: 'quran-cat', name: 'Quran', icon: 'book' },
      proposed_by: { id: MEMBER.id, display_name: 'Adam' },
    });
    // only the goals that use the proposed unit (matched case-insensitively) wait on it
    expect(units[0].waiting_goals.map((g) => g.id)).toEqual(['g2']);
    expect(units[0].category.units.map((u) => u.name)).toEqual(['pages']);
  });

  it('only looks at my group, and only at types that are themselves still pending', async () => {
    routeQueries();
    await listRequests(GROUP_ID);
    for (const c of mockQuery.mock.calls) expect(c[1]).toEqual([GROUP_ID]);
    const unitSql = calls(/FROM category_units cu[\s\S]*cu\.status = 'pending'/)[0][0];
    expect(unitSql).toMatch(/c\.status = 'approved'/);
  });

  it('answers null for a proposer who has left', async () => {
    routeQueries([
      /FROM categories c[\s\S]*c\.status = 'pending'/,
      { rows: [{ ...pendingType, proposed_by: null, proposer_name: null }] },
    ]);
    const { types } = await listRequests(GROUP_ID);
    expect(types[0].proposed_by).toBeNull();
  });

  describe('similar types', () => {
    const approved = (id: string, name: string, units: string[]) => ({
      id,
      name,
      unit_names: units,
    });

    it('lists approved types that share a unit name or a name word with the proposal', async () => {
      routeQueries(
        [/FROM categories c[\s\S]*c\.status = 'pending'/, { rows: [pendingType] }],
        [
          /FROM categories c[\s\S]*c\.status = 'approved'/,
          {
            rows: [
              approved('c1', 'Pool swimming', ['lengths']), // shares the word "swimming"
              approved('c2', 'Fitness', ['minutes', 'Meters']), // shares a unit (case-insensitive)
              approved('c3', 'Reading', ['pages']), // nothing in common
              approved('c4', 'Quran', []), // nothing in common
            ],
          },
        ],
      );
      const { types } = await listRequests(GROUP_ID);
      expect(types[0].similar).toEqual([
        { id: 'c1', name: 'Pool swimming', units: ['lengths'] },
        { id: 'c2', name: 'Fitness', units: ['minutes', 'Meters'] },
      ]);
    });

    it('ignores short filler words in names', async () => {
      routeQueries(
        [
          /FROM categories c[\s\S]*c\.status = 'pending'/,
          { rows: [{ ...pendingType, name: 'Time of day', units: [unit({ name: 'x' })] }] },
        ],
        [
          /FROM categories c[\s\S]*c\.status = 'approved'/,
          { rows: [approved('c1', 'Rest of week', ['y'])] },
        ],
      );
      const { types } = await listRequests(GROUP_ID);
      expect(types[0].similar).toEqual([]);
    });
  });
});

describe('approveGoalType', () => {
  const pendingRow = {
    rows: [{ id: CAT_ID, name: 'Swimming', status: 'pending', proposed_by: MEMBER.id }],
  };
  const summaryRow = {
    rows: [
      {
        id: CAT_ID,
        name: 'Swimming',
        icon: 'wave',
        sort_order: 6,
        goal_type: 'accumulation',
        status: 'approved',
        units: [unit()],
        goals_this_month: 1,
      },
    ],
  };
  const baseRoutes = (): Route[] => [
    [/FROM categories[\s\S]*FOR UPDATE/, pendingRow],
    [
      /SELECT id, is_main FROM category_units/,
      {
        rows: [
          { id: UNIT_ID, is_main: true },
          { id: UNIT_2_ID, is_main: false },
        ],
      },
    ],
    [/UPDATE categories SET/, { rows: [{ name: 'Swimming', goal_type: 'accumulation' }] }],
    [/SELECT c\.id, c\.name, c\.icon/, summaryRow],
  ];

  it('approves the type and its units and activates the waiting goals, in one transaction', async () => {
    routeQueries(...baseRoutes());
    const result = await approveGoalType(ADMIN, CAT_ID, {});

    expect(result.status).toBe('ok');
    if (result.status !== 'ok') return;
    expect(result.category.name).toBe('Swimming');
    expect(result.category.units).toHaveLength(1);
    expect(result.name).toBe('Swimming');
    expect(result.proposer_id).toBe(MEMBER.id);

    const lock = calls(/FOR UPDATE/)[0];
    expect(lock[1]).toEqual([CAT_ID, GROUP_ID]);
    const typeUpdate = calls(/UPDATE categories SET/)[0];
    expect(typeUpdate[0]).toMatch(/status = 'approved'/);
    expect(typeUpdate[1]).toEqual([CAT_ID, null, null, null, ADMIN.id]);

    const unitUpdate = calls(/UPDATE category_units SET status = 'approved'/)[0];
    expect(unitUpdate[0]).toMatch(/status = 'pending'/);
    expect(unitUpdate[1]).toEqual([CAT_ID, ADMIN.id]);

    const goalUpdate = calls(/UPDATE goals SET status = 'active'/)[0];
    expect(goalUpdate[0]).toMatch(/status = 'pending'/);
    expect(goalUpdate[1]).toEqual([CAT_ID, 'accumulation']);

    expect(calls(/COMMIT/)).toHaveLength(1);
  });

  it('applies the admin edits: name, icon, goal type, rates and extra units', async () => {
    routeQueries(
      ...baseRoutes().slice(0, 1),
      [
        /SELECT id, is_main FROM category_units/,
        {
          rows: [
            { id: UNIT_ID, is_main: true },
            { id: UNIT_2_ID, is_main: false },
          ],
        },
      ],
      [
        /SELECT c\.id, c\.name, c\.icon/,
        { rows: [{ ...summaryRow.rows[0], name: 'Open water', goal_type: 'measurement' }] },
      ],
    );
    await approveGoalType(ADMIN, CAT_ID, {
      name: 'Open water',
      icon: 'leaf',
      goal_type: 'measurement',
      units: [
        { id: UNIT_2_ID, to_base: 0.05 },
        { id: UNIT_ID, to_base: 1 },
      ],
      add_units: [{ name: 'yards', to_base: 0.036 }],
    });

    expect(calls(/UPDATE categories SET/)[0][1]).toEqual([
      CAT_ID,
      'Open water',
      'leaf',
      'measurement',
      ADMIN.id,
    ]);
    const rates = calls(/UPDATE category_units SET to_base/);
    expect(rates).toHaveLength(1); // the main unit's "1" is not an edit
    expect(rates[0][1]).toEqual([UNIT_2_ID, CAT_ID, 0.05]);
    const added = calls(/INSERT INTO category_units/)[0];
    // [category_id, name, to_base, is_main, proposed_by]
    expect(added[1]).toEqual([CAT_ID, 'yards', 0.036, false, ADMIN.id]);
    // waiting goals follow the edited goal type
    expect(calls(/UPDATE goals SET status = 'active'/)[0][1]).toEqual([CAT_ID, 'measurement']);
  });

  it('refuses to change the main unit rate or to edit a unit of another type, applying nothing', async () => {
    routeQueries(...baseRoutes());
    const main = await approveGoalType(ADMIN, CAT_ID, { units: [{ id: UNIT_ID, to_base: 2 }] });
    expect(main).toMatchObject({ status: 'invalid_unit' });
    const foreign = await approveGoalType(ADMIN, CAT_ID, {
      units: [{ id: 'not-my-unit', to_base: 2 }],
    });
    expect(foreign).toMatchObject({ status: 'invalid_unit' });
    expect(calls(/^UPDATE/)).toHaveLength(0);
  });

  it('answers not_found for another group, a missing id or a malformed id', async () => {
    routeQueries([/FOR UPDATE/, { rows: [] }]);
    await expect(approveGoalType(ADMIN, CAT_ID, {})).resolves.toEqual({ status: 'not_found' });
    mockQuery.mockClear();
    await expect(approveGoalType(ADMIN, 'nope', {})).resolves.toEqual({ status: 'not_found' });
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it.each(['approved', 'rejected'])(
    'answers not_pending for a %s type and changes nothing',
    async (status) => {
      routeQueries([
        /FOR UPDATE/,
        { rows: [{ id: CAT_ID, name: 'Swimming', status, proposed_by: null }] },
      ]);
      await expect(approveGoalType(ADMIN, CAT_ID, {})).resolves.toEqual({ status: 'not_pending' });
      expect(calls(/^UPDATE/)).toHaveLength(0);
    },
  );

  it('answers name_taken (and rolls back) when the new name collides', async () => {
    routeQueries(...baseRoutes().slice(0, 2), [
      /UPDATE categories SET/,
      uniqueViolation('categories_group_name_idx'),
    ]);
    await expect(approveGoalType(ADMIN, CAT_ID, { name: 'Fitness' })).resolves.toEqual({
      status: 'name_taken',
      what: 'type',
    });
    expect(calls(/ROLLBACK/)).toHaveLength(1);
  });

  it('answers name_taken for a colliding extra unit', async () => {
    routeQueries(...baseRoutes(), [
      /INSERT INTO category_units/,
      uniqueViolation('category_units_name_idx'),
    ]);
    await expect(
      approveGoalType(ADMIN, CAT_ID, { add_units: [{ name: 'laps', to_base: 2 }] }),
    ).resolves.toEqual({ status: 'name_taken', what: 'unit' });
  });
});

describe('rejectGoalType', () => {
  const pendingRow = {
    rows: [{ id: CAT_ID, name: 'Swimming', status: 'pending', proposed_by: MEMBER.id }],
  };

  it('rejects the type and its units, and rejects the waiting goals', async () => {
    routeQueries([/FOR UPDATE/, pendingRow]);
    const result = await rejectGoalType(ADMIN, CAT_ID, 'Use Fitness instead');

    expect(result).toEqual({
      status: 'ok',
      name: 'Swimming',
      proposer_id: MEMBER.id,
      note: 'Use Fitness instead',
    });
    const type = calls(/UPDATE categories SET status = 'rejected'/)[0];
    expect(type[1]).toEqual([CAT_ID, ADMIN.id, 'Use Fitness instead']);
    expect(calls(/UPDATE category_units SET status = 'rejected'/)[0][1]).toEqual([
      CAT_ID,
      ADMIN.id,
      'Use Fitness instead',
    ]);
    const goals = calls(/UPDATE goals SET status = 'rejected'/)[0];
    expect(goals[0]).toMatch(/status = 'pending'/);
    expect(goals[1]).toEqual([CAT_ID]);
    expect(calls(/COMMIT/)).toHaveLength(1);
  });

  it('stores no note when none is given', async () => {
    routeQueries([/FOR UPDATE/, pendingRow]);
    const result = await rejectGoalType(ADMIN, CAT_ID);
    expect(result).toMatchObject({ status: 'ok', note: null });
    expect(calls(/UPDATE categories SET status = 'rejected'/)[0][1][2]).toBeNull();
  });

  it('answers not_found / not_pending', async () => {
    routeQueries([/FOR UPDATE/, { rows: [] }]);
    await expect(rejectGoalType(ADMIN, CAT_ID)).resolves.toEqual({ status: 'not_found' });
    routeQueries([
      /FOR UPDATE/,
      { rows: [{ id: CAT_ID, name: 'x', status: 'approved', proposed_by: null }] },
    ]);
    await expect(rejectGoalType(ADMIN, CAT_ID)).resolves.toEqual({ status: 'not_pending' });
    await expect(rejectGoalType(ADMIN, 'nope')).resolves.toEqual({ status: 'not_found' });
  });
});

describe('approveUnit', () => {
  const pendingUnit = {
    rows: [
      {
        id: UNIT_ID,
        name: 'hizb',
        status: 'pending',
        is_main: false,
        category_id: CAT_ID,
        category_name: 'Quran',
        category_status: 'approved',
        proposed_by: MEMBER.id,
      },
    ],
  };
  const approvedRow = {
    rows: [{ id: UNIT_ID, name: 'hizb', to_base: '10', is_main: false, sort_order: 1 }],
  };

  it('approves the unit and activates the goals waiting on it', async () => {
    routeQueries([/FOR UPDATE/, pendingUnit], [/UPDATE category_units SET/, approvedRow]);
    const result = await approveUnit(ADMIN, UNIT_ID, {});

    expect(result).toEqual({
      status: 'ok',
      unit: { id: UNIT_ID, name: 'hizb', to_base: 10, is_main: false, sort_order: 1 },
      category_name: 'Quran',
      proposer_id: MEMBER.id,
    });
    expect(calls(/FOR UPDATE/)[0][1]).toEqual([UNIT_ID, GROUP_ID]);
    expect(calls(/UPDATE category_units SET/)[0][1]).toEqual([UNIT_ID, null, ADMIN.id]);
    const goals = calls(/UPDATE goals SET status = 'active'/)[0];
    expect(goals[0]).toMatch(/lower\(unit\) = lower\(\$2\)/);
    expect(goals[1]).toEqual([CAT_ID, 'hizb']);
  });

  it('lets the admin fix the rate', async () => {
    routeQueries([/FOR UPDATE/, pendingUnit], [/UPDATE category_units SET/, approvedRow]);
    await approveUnit(ADMIN, UNIT_ID, { to_base: 20 });
    expect(calls(/UPDATE category_units SET/)[0][1]).toEqual([UNIT_ID, 20, ADMIN.id]);
  });

  it('answers not_found for other groups and malformed ids, not_pending for decided or orphaned units', async () => {
    routeQueries([/FOR UPDATE/, { rows: [] }]);
    await expect(approveUnit(ADMIN, UNIT_ID, {})).resolves.toEqual({ status: 'not_found' });
    await expect(approveUnit(ADMIN, 'nope', {})).resolves.toEqual({ status: 'not_found' });

    routeQueries([/FOR UPDATE/, { rows: [{ ...pendingUnit.rows[0], status: 'approved' }] }]);
    await expect(approveUnit(ADMIN, UNIT_ID, {})).resolves.toEqual({ status: 'not_pending' });

    // a unit of a type that is itself under review is decided with its type
    routeQueries([
      /FOR UPDATE/,
      { rows: [{ ...pendingUnit.rows[0], category_status: 'pending' }] },
    ]);
    await expect(approveUnit(ADMIN, UNIT_ID, {})).resolves.toEqual({ status: 'not_pending' });
  });
});

describe('rejectUnit', () => {
  const pendingUnit = {
    rows: [
      {
        id: UNIT_ID,
        name: 'books',
        status: 'pending',
        is_main: false,
        category_id: CAT_ID,
        category_name: 'Reading',
        category_status: 'approved',
        proposed_by: MEMBER.id,
      },
    ],
  };

  it('rejects the unit and the goals waiting on it, storing the note', async () => {
    routeQueries([/FOR UPDATE/, pendingUnit]);
    const result = await rejectUnit(ADMIN, UNIT_ID, 'Pages are enough');

    expect(result).toEqual({
      status: 'ok',
      unit_name: 'books',
      category_name: 'Reading',
      proposer_id: MEMBER.id,
      note: 'Pages are enough',
    });
    const unit = calls(/UPDATE category_units SET status = 'rejected'/)[0];
    expect(unit[0]).toMatch(/is_main = FALSE/);
    expect(unit[1]).toEqual([UNIT_ID, ADMIN.id, 'Pages are enough']);
    const goals = calls(/UPDATE goals SET status = 'rejected'/)[0];
    expect(goals[1]).toEqual([CAT_ID, 'books']);
  });

  it('answers not_found / not_pending', async () => {
    routeQueries([/FOR UPDATE/, { rows: [] }]);
    await expect(rejectUnit(ADMIN, UNIT_ID)).resolves.toEqual({ status: 'not_found' });
    routeQueries([/FOR UPDATE/, { rows: [{ ...pendingUnit.rows[0], status: 'rejected' }] }]);
    await expect(rejectUnit(ADMIN, UNIT_ID)).resolves.toEqual({ status: 'not_pending' });
  });
});

describe('updateGoalType', () => {
  const summaryRow = {
    rows: [
      {
        id: CAT_ID,
        name: 'Swimming',
        icon: 'wave',
        sort_order: 6,
        goal_type: 'accumulation',
        status: 'approved',
        units: [unit()],
        goals_this_month: 0,
      },
    ],
  };
  const routes = (): Route[] => [
    [
      /FROM categories[\s\S]*FOR UPDATE/,
      { rows: [{ id: CAT_ID, name: 'Swimming', status: 'approved', proposed_by: null }] },
    ],
    [
      /SELECT id, is_main FROM category_units/,
      {
        rows: [
          { id: UNIT_ID, is_main: true },
          { id: UNIT_2_ID, is_main: false },
        ],
      },
    ],
    [/UPDATE categories SET/, { rows: [{ name: 'Pool', goal_type: 'accumulation' }] }],
    [/SELECT c\.id, c\.name, c\.icon/, summaryRow],
  ];

  it('edits name, icon and rates and adds units, without touching goals or approval', async () => {
    routeQueries(...routes());
    const result = await updateGoalType(ADMIN, CAT_ID, {
      name: 'Pool',
      icon: 'wave',
      units: [{ id: UNIT_2_ID, to_base: 0.05 }],
      add_units: [{ name: 'yards', to_base: 0.036 }],
    });

    expect(result.status).toBe('ok');
    const update = calls(/UPDATE categories SET/)[0];
    expect(update[0]).not.toMatch(/status/);
    expect(update[1]).toEqual([CAT_ID, 'Pool', 'wave', null]);
    expect(calls(/UPDATE category_units SET to_base/)[0][1]).toEqual([UNIT_2_ID, CAT_ID, 0.05]);
    // [category_id, name, to_base, is_main, proposed_by]; edits by the admin are approved at once
    expect(calls(/INSERT INTO category_units/)[0][1].slice(0, 4)).toEqual([
      CAT_ID,
      'yards',
      0.036,
      false,
    ]);
    expect(calls(/UPDATE goals/)).toHaveLength(0);
    expect(calls(/UPDATE category_units SET status/)).toHaveLength(0);
  });

  it('only edits approved types of my group', async () => {
    routeQueries([
      /FOR UPDATE/,
      { rows: [{ id: CAT_ID, name: 'Swimming', status: 'pending', proposed_by: null }] },
    ]);
    await expect(updateGoalType(ADMIN, CAT_ID, { name: 'x' })).resolves.toEqual({
      status: 'not_found',
    });
    routeQueries([/FOR UPDATE/, { rows: [] }]);
    await expect(updateGoalType(ADMIN, CAT_ID, { name: 'x' })).resolves.toEqual({
      status: 'not_found',
    });
    expect(calls(/^UPDATE/)).toHaveLength(0);
  });

  it('refuses to change the main unit rate', async () => {
    routeQueries(...routes());
    await expect(
      updateGoalType(ADMIN, CAT_ID, { units: [{ id: UNIT_ID, to_base: 3 }] }),
    ).resolves.toMatchObject({
      status: 'invalid_unit',
    });
    expect(calls(/^UPDATE/)).toHaveLength(0);
  });

  it('answers name_taken when the name collides', async () => {
    routeQueries(...routes().slice(0, 2), [
      /UPDATE categories SET/,
      uniqueViolation('categories_group_name_idx'),
    ]);
    await expect(updateGoalType(ADMIN, CAT_ID, { name: 'Fitness' })).resolves.toEqual({
      status: 'name_taken',
      what: 'type',
    });
  });

  it('makes the first added unit of a type without units its main unit', async () => {
    routeQueries(
      ...routes().slice(0, 1),
      [/SELECT id, is_main FROM category_units/, { rows: [] }],
      [/UPDATE categories SET/, { rows: [{ name: 'Swimming', goal_type: 'accumulation' }] }],
      [/SELECT c\.id, c\.name, c\.icon/, summaryRow],
    );
    await updateGoalType(ADMIN, CAT_ID, {
      add_units: [
        { name: 'laps', to_base: 4 },
        { name: 'meters', to_base: 0.04 },
      ],
    });
    const inserts = calls(/INSERT INTO category_units/).map((c) => c[1].slice(0, 4));
    expect(inserts).toEqual([
      [CAT_ID, 'laps', 1, true],
      [CAT_ID, 'meters', 0.04, false],
    ]);
  });
});

describe('resolveGoalType', () => {
  const typeRow = (over: Record<string, unknown> = {}) => ({
    rows: [
      {
        id: CAT_ID,
        name: 'Swimming',
        goal_type: 'accumulation',
        status: 'approved',
        proposed_by: null,
        ...over,
      },
    ],
  });
  const unitRow = (over: Record<string, unknown> = {}) => ({
    rows: [{ id: UNIT_ID, name: 'laps', status: 'approved', proposed_by: null, ...over }],
  });

  it('resolves an approved type and unit to an active goal, using the unit canonical spelling', async () => {
    routeQueries([/FROM categories/, typeRow()], [/FROM category_units/, unitRow()]);
    const result = await resolveGoalType(MEMBER, CAT_ID, 'LAPS', { allowOwnPending: false });

    expect(result).toEqual({
      status: 'ok',
      category: { id: CAT_ID, name: 'Swimming', goal_type: 'accumulation' },
      unit: 'laps',
      goalStatus: 'active',
    });
    expect(calls(/FROM categories/)[0][1]).toEqual([CAT_ID, GROUP_ID]);
    const unitCall = calls(/FROM category_units/)[0];
    expect(unitCall[0]).toMatch(/status <> 'rejected'/);
    expect(unitCall[1]).toEqual([CAT_ID, 'LAPS']);
  });

  it('answers unknown_category for another group, a malformed id or a rejected type', async () => {
    routeQueries([/FROM categories/, { rows: [] }]);
    await expect(
      resolveGoalType(MEMBER, CAT_ID, 'laps', { allowOwnPending: true }),
    ).resolves.toEqual({ status: 'unknown_category' });
    mockQuery.mockClear();
    await expect(
      resolveGoalType(MEMBER, 'nope', 'laps', { allowOwnPending: true }),
    ).resolves.toEqual({ status: 'unknown_category' });
    expect(mockQuery).not.toHaveBeenCalled();

    routeQueries([/FROM categories/, typeRow({ status: 'rejected', proposed_by: MEMBER.id })]);
    await expect(
      resolveGoalType(MEMBER, CAT_ID, 'laps', { allowOwnPending: true }),
    ).resolves.toEqual({ status: 'unknown_category' });
  });

  it('answers unknown_unit when the type has no such unit (or only a rejected one)', async () => {
    routeQueries([/FROM categories/, typeRow()], [/FROM category_units/, { rows: [] }]);
    await expect(
      resolveGoalType(MEMBER, CAT_ID, 'furlongs', { allowOwnPending: false }),
    ).resolves.toEqual({ status: 'unknown_unit' });
  });

  describe('pending types and units', () => {
    it('lets me use my own pending type, giving a pending goal', async () => {
      routeQueries(
        [/FROM categories/, typeRow({ status: 'pending', proposed_by: MEMBER.id })],
        [/FROM category_units/, unitRow({ status: 'pending', proposed_by: MEMBER.id })],
      );
      await expect(
        resolveGoalType(MEMBER, CAT_ID, 'laps', { allowOwnPending: true }),
      ).resolves.toMatchObject({
        status: 'ok',
        goalStatus: 'pending',
      });
    });

    it('lets me use my own pending unit on an approved type', async () => {
      routeQueries(
        [/FROM categories/, typeRow()],
        [
          /FROM category_units/,
          unitRow({ name: 'meters', status: 'pending', proposed_by: MEMBER.id }),
        ],
      );
      await expect(
        resolveGoalType(MEMBER, CAT_ID, 'meters', { allowOwnPending: true }),
      ).resolves.toMatchObject({
        status: 'ok',
        unit: 'meters',
        goalStatus: 'pending',
      });
    });

    it("does not let me use someone else's pending type or unit", async () => {
      routeQueries(
        [/FROM categories/, typeRow({ status: 'pending', proposed_by: TEAMMATE })],
        [/FROM category_units/, unitRow({ status: 'pending', proposed_by: TEAMMATE })],
      );
      await expect(
        resolveGoalType(MEMBER, CAT_ID, 'laps', { allowOwnPending: true }),
      ).resolves.toEqual({ status: 'unknown_category' });

      routeQueries(
        [/FROM categories/, typeRow()],
        [/FROM category_units/, unitRow({ status: 'pending', proposed_by: TEAMMATE })],
      );
      await expect(
        resolveGoalType(MEMBER, CAT_ID, 'laps', { allowOwnPending: true }),
      ).resolves.toEqual({ status: 'unknown_unit' });
    });

    it('does not let me use even my own pending type or unit when pending is not allowed', async () => {
      routeQueries(
        [/FROM categories/, typeRow({ status: 'pending', proposed_by: MEMBER.id })],
        [/FROM category_units/, unitRow({ status: 'pending', proposed_by: MEMBER.id })],
      );
      await expect(
        resolveGoalType(MEMBER, CAT_ID, 'laps', { allowOwnPending: false }),
      ).resolves.toEqual({ status: 'unknown_category' });

      routeQueries(
        [/FROM categories/, typeRow()],
        [/FROM category_units/, unitRow({ status: 'pending', proposed_by: MEMBER.id })],
      );
      await expect(
        resolveGoalType(MEMBER, CAT_ID, 'laps', { allowOwnPending: false }),
      ).resolves.toEqual({ status: 'unknown_unit' });
    });
  });
});
