import { getGroupCompare } from '../compareService';
import * as appClock from '../appClock';

jest.mock('../../db/pool', () => ({
  pool: { query: jest.fn() },
}));

import { pool } from '../../db/pool';
const mockQuery = pool.query as jest.Mock;

const GROUP = '22222222-2222-4222-8222-222222222222';
const CATEGORY = '44444444-4444-4444-8444-444444444444';

const ME = { user_id: 'u-me', display_name: 'Me', avatar_color: '#111111', sort_order: 0 };
const LAYLA = { user_id: 'u-layla', display_name: 'Layla', avatar_color: '#222222', sort_order: 1 };
const ADAM = { user_id: 'u-adam', display_name: 'Adam', avatar_color: '#333333', sort_order: 2 };

const UNITS = [
  { id: 'cu1', name: 'pages', to_base: '1', is_main: true, sort_order: 0 },
  { id: 'cu2', name: 'chapters', to_base: '20', is_main: false, sort_order: 1 },
  { id: 'cu3', name: 'books', to_base: null, is_main: false, sort_order: 2 },
];

function categoryRow(over: Record<string, unknown> = {}) {
  return { id: CATEGORY, name: 'Reading', goal_type: 'accumulation', status: 'approved', units: UNITS, ...over };
}

type Who = typeof ME;
const entry = (who: Who, goalId: string, unit: string, day: string | null, amount: number | string) => ({
  ...who,
  goal_id: goalId,
  unit,
  day,
  amount: String(amount),
  start_date: '2026-12-01',
  end_date: '2026-12-31',
});

/** The category query, then the goals query. */
function mockDb(goalRows: unknown[], category: unknown = categoryRow()) {
  mockQuery
    .mockResolvedValueOnce({ rows: category ? [category] : [] })
    .mockResolvedValueOnce({ rows: goalRows });
}

beforeEach(() => {
  mockQuery.mockReset();
  jest.spyOn(appClock, 'appToday').mockReturnValue('2026-12-10');
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('getGroupCompare', () => {
  it('converts each goal into the main unit with its to_base rate', async () => {
    mockDb([
      entry(ME, 'g1', 'pages', '2026-12-02', 30),
      entry(LAYLA, 'g2', 'chapters', '2026-12-02', 2),
      entry(LAYLA, 'g2', 'chapters', '2026-12-04', 0.5),
    ]);

    const res = await getGroupCompare(GROUP, CATEGORY, '2026-12');
    if ('error' in res) throw new Error(res.error);

    expect(res.category).toEqual({
      id: CATEGORY,
      name: 'Reading',
      units: [
        { id: 'cu1', name: 'pages', to_base: 1, is_main: true, sort_order: 0 },
        { id: 'cu2', name: 'chapters', to_base: 20, is_main: false, sort_order: 1 },
        { id: 'cu3', name: 'books', to_base: null, is_main: false, sort_order: 2 },
      ],
    });
    const layla = res.members.find((m) => m.user.id === 'u-layla')!;
    expect(layla.daily[1]).toBe(40); // 2 chapters on Dec 2
    expect(layla.daily[3]).toBe(10); // 0.5 chapters on Dec 4
    expect(layla.total).toBe(50);
    expect(layla.goal_count).toBe(1);
    expect(layla.user).toEqual({ id: 'u-layla', display_name: 'Layla', avatar_color: '#222222' });
    const me = res.members.find((m) => m.user.id === 'u-me')!;
    expect(me.total).toBe(30);
  });

  it('asks the database once for all goals, scoped to the group, category, month and window', async () => {
    mockDb([]);
    await getGroupCompare(GROUP, CATEGORY, '2026-12');

    expect(mockQuery).toHaveBeenCalledTimes(2);
    const [catSql, catParams] = mockQuery.mock.calls[0];
    expect(catSql).toMatch(/FROM categories/);
    expect(catParams).toEqual([CATEGORY, GROUP]);
    const [sql, params] = mockQuery.mock.calls[1];
    expect(sql).toMatch(/is_archived/);
    expect(sql).toMatch(/status = 'active'/);
    expect(params).toEqual([GROUP, CATEGORY, '2026-12-01', '2026-12-31', '2026-12-10']);
  });

  it('sums several goals of the same person in the type and counts them', async () => {
    mockDb([
      entry(ME, 'g1', 'pages', '2026-12-01', 10),
      entry(ME, 'g1', 'pages', '2026-12-03', 5),
      entry(ME, 'g2', 'chapters', '2026-12-03', 1),
    ]);

    const res = await getGroupCompare(GROUP, CATEGORY, '2026-12');
    if ('error' in res) throw new Error(res.error);

    expect(res.members).toHaveLength(1);
    expect(res.members[0].goal_count).toBe(2);
    expect(res.members[0].daily.slice(0, 4)).toEqual([10, 0, 25, 0]);
    expect(res.members[0].total).toBe(35);
  });

  it('leaves goals whose unit has no rate out and lists them as unconverted', async () => {
    mockDb([
      entry(ME, 'g1', 'pages', '2026-12-02', 10),
      entry(ADAM, 'g2', 'books', '2026-12-02', 1), // no rate
      entry(LAYLA, 'g3', 'laps', null, 0), // not one of the type's units
      entry(ME, 'g4', 'books', null, 0), // a second unconverted goal for the same person
    ]);

    const res = await getGroupCompare(GROUP, CATEGORY, '2026-12');
    if ('error' in res) throw new Error(res.error);

    expect(res.members.map((m) => m.user.id)).toEqual(['u-me']);
    expect(res.members[0].total).toBe(10);
    expect(res.members[0].goal_count).toBe(1);
    expect(res.unconverted).toEqual([
      { user: { id: 'u-adam', display_name: 'Adam', avatar_color: '#333333' }, unit: 'books' },
      { user: { id: 'u-layla', display_name: 'Layla', avatar_color: '#222222' }, unit: 'laps' },
      { user: { id: 'u-me', display_name: 'Me', avatar_color: '#111111' }, unit: 'books' },
    ]);
  });

  it('lists one unconverted entry per goal, however many days it was logged', async () => {
    mockDb([
      entry(ADAM, 'g2', 'books', '2026-12-02', 1),
      entry(ADAM, 'g2', 'books', '2026-12-03', 1),
    ]);
    const res = await getGroupCompare(GROUP, CATEGORY, '2026-12');
    if ('error' in res) throw new Error(res.error);
    expect(res.members).toEqual([]);
    expect(res.unconverted).toHaveLength(1);
  });

  it('keeps a person who logged nothing, with zeros', async () => {
    mockDb([entry(ME, 'g1', 'pages', null, 0)]);
    const res = await getGroupCompare(GROUP, CATEGORY, '2026-12');
    if ('error' in res) throw new Error(res.error);
    expect(res.members).toHaveLength(1);
    expect(res.members[0].total).toBe(0);
    expect(res.members[0].daily).toEqual(new Array(10).fill(0));
  });

  it('sorts by total descending, then by the profile sort order', async () => {
    mockDb([
      entry(ME, 'g1', 'pages', '2026-12-02', 10),
      entry(LAYLA, 'g2', 'pages', '2026-12-02', 40),
      entry(ADAM, 'g3', 'pages', '2026-12-02', 10),
    ]);
    const res = await getGroupCompare(GROUP, CATEGORY, '2026-12');
    if ('error' in res) throw new Error(res.error);
    expect(res.members.map((m) => m.user.display_name)).toEqual(['Layla', 'Me', 'Adam']);
  });

  it("uses today's date on the group clock as the end of the window and sizes daily to match", async () => {
    mockDb([entry(ME, 'g1', 'pages', '2026-12-10', 7)]);
    const res = await getGroupCompare(GROUP, CATEGORY, '2026-12');
    if ('error' in res) throw new Error(res.error);

    expect(res.period_key).toBe('2026-12');
    expect(res.start_date).toBe('2026-12-01');
    expect(res.end_date).toBe('2026-12-10');
    expect(res.days).toBe(10);
    expect(res.members[0].daily).toHaveLength(10);
    expect(res.members[0].daily[9]).toBe(7); // index 0 = day 1
  });

  it('ends at the reference date when it is inside the month', async () => {
    mockDb([entry(ME, 'g1', 'pages', '2026-12-05', 7)]);
    const res = await getGroupCompare(GROUP, CATEGORY, '2026-12', '2026-12-05');
    if ('error' in res) throw new Error(res.error);

    expect(res.end_date).toBe('2026-12-05');
    expect(res.days).toBe(5);
    expect(mockQuery.mock.calls[1][1].slice(2)).toEqual(['2026-12-01', '2026-12-31', '2026-12-05']);
  });

  it('covers the whole month for a past month, whatever today is', async () => {
    mockDb([entry(ME, 'g1', 'pages', '2026-11-30', 4)]);
    const res = await getGroupCompare(GROUP, CATEGORY, '2026-11');
    if ('error' in res) throw new Error(res.error);

    expect(res.start_date).toBe('2026-11-01');
    expect(res.end_date).toBe('2026-11-30');
    expect(res.days).toBe(30);
    expect(res.members[0].daily).toHaveLength(30);
    expect(res.members[0].daily[29]).toBe(4);
  });

  it('clamps a reference date past the end of the month to the last day', async () => {
    mockDb([]);
    const res = await getGroupCompare(GROUP, CATEGORY, '2026-02', '2026-03-15');
    if ('error' in res) throw new Error(res.error);
    expect(res.end_date).toBe('2026-02-28');
    expect(res.days).toBe(28);
  });

  it('has no days for a month that has not started: nothing to compare yet', async () => {
    mockDb([entry(ME, 'g1', 'pages', null, 0)]);
    const res = await getGroupCompare(GROUP, CATEGORY, '2027-01');
    if ('error' in res) throw new Error(res.error);

    expect(res.start_date).toBe('2027-01-01');
    expect(res.end_date).toBe('2027-01-01');
    expect(res.days).toBe(0);
    expect(res.members).toHaveLength(1);
    expect(res.members[0].daily).toEqual([]);
    expect(res.members[0].total).toBe(0);
  });

  it('ignores a day outside the window if the database returns one', async () => {
    mockDb([entry(ME, 'g1', 'pages', '2026-12-20', 99), entry(ME, 'g1', 'pages', '2026-11-30', 99)]);
    const res = await getGroupCompare(GROUP, CATEGORY, '2026-12');
    if ('error' in res) throw new Error(res.error);
    expect(res.members[0].total).toBe(0);
  });

  it('rounds to two decimals so float noise does not reach the chart', async () => {
    mockDb([
      entry(ME, 'g1', 'pages', '2026-12-02', 0.1),
      entry(ME, 'g1', 'pages', '2026-12-03', 0.2),
      entry(ME, 'g2', 'chapters', '2026-12-02', 0.2), // 0.2 * 20 = 4.000000000000001-ish
    ]);
    const res = await getGroupCompare(GROUP, CATEGORY, '2026-12');
    if ('error' in res) throw new Error(res.error);
    expect(res.members[0].daily[1]).toBe(4.1);
    expect(res.members[0].daily[2]).toBe(0.2);
    expect(res.members[0].total).toBe(4.3);
  });

  it('returns not_found when the category is not in the group', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    expect(await getGroupCompare(GROUP, CATEGORY, '2026-12')).toEqual({ error: 'not_found' });
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });

  it('returns not_found for a type that is not approved (the Family view never shows it)', async () => {
    mockDb([], categoryRow({ status: 'pending' }));
    expect(await getGroupCompare(GROUP, CATEGORY, '2026-12')).toEqual({ error: 'not_found' });
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });

  it('retains net progress when individual measurement changes round to zero', async () => {
    mockDb([
      { ...entry(ME, 'g1', 'lbs', '2026-12-01', 199.99), start_value: '200', target_value: '180' },
      { ...entry(ME, 'g1', 'lbs', '2026-12-02', 199.98), start_value: '200', target_value: '180' },
    ], categoryRow({ goal_type: 'measurement', units: [
      { ...UNITS[0], name: 'kg' }, { ...UNITS[1], name: 'lbs', to_base: '0.45' },
    ] }));

    const res = await getGroupCompare(GROUP, CATEGORY, '2026-12', '2026-12-02');

    expect(res).toMatchObject({ members: [{ daily: [0, 0.01], total: 0.01 }] });
  });

  it("compares signed movement from each goal's starting reading and converts units", async () => {
    const mine = { start_value: '200', target_value: '180' };
    const layla = { start_value: '50', target_value: '55' };
    mockDb([
      { ...entry(ME, 'g1', 'lbs', '2026-12-02', 197), ...mine },
      { ...entry(ME, 'g1', 'lbs', '2026-12-04', 198), ...mine },
      { ...entry(LAYLA, 'g2', 'kg', '2026-12-01', 49), ...layla },
      { ...entry(LAYLA, 'g2', 'kg', '2026-12-05', 52), ...layla },
      { ...entry(LAYLA, 'g3', 'kg', '2026-12-02', 99), start_value: null, target_value: '50' },
      { ...entry(ADAM, 'g4', 'kg', null, 0), start_value: '80', target_value: '75' },
    ], categoryRow({ goal_type: 'measurement', units: [
      { ...UNITS[0], name: 'kg' }, { ...UNITS[1], name: 'lbs', to_base: '0.45' },
    ] }));

    const res = await getGroupCompare(GROUP, CATEGORY, '2026-12', '2026-12-06');

    expect(res).toMatchObject({ members: [
      { user: { id: LAYLA.user_id }, daily: [-1, 0, 0, 0, 3, 0], total: 2 },
      { user: { id: ME.user_id }, daily: [0, 1.35, 0, -0.45, 0, 0], total: 0.9 },
      { user: { id: ADAM.user_id }, daily: [0, 0, 0, 0, 0, 0], total: 0 },
    ] });
  });
});
