jest.mock('../../db/pool', () => ({ pool: { connect: jest.fn(), query: jest.fn() } }));
jest.mock('../demoLoginService', () => ({
  ensureDemoLogins: jest.fn().mockResolvedValue(undefined),
}));

import { pool } from '../../db/pool';
import { seedDatabase } from '../seedService';
import { seedDemoDatabase } from '../demoSeedService';

type Call = { sql: string; params: unknown[] };

/** Runs a seed against a fake client that records every statement and hands out sequential ids. */
async function runSeed(seed: () => Promise<void>): Promise<Call[]> {
  const calls: Call[] = [];
  let n = 0;
  const query = jest.fn(async (sql: string, params: unknown[] = []) => {
    calls.push({ sql, params });
    return { rows: [{ id: `id-${n++}` }] };
  });
  (pool.connect as jest.Mock).mockResolvedValue({ query, release: jest.fn() });
  await seed();
  return calls;
}

const insertsInto = (calls: Call[], table: string) =>
  calls.filter((c) => new RegExp(`INSERT INTO ${table}\\b`).test(c.sql));

/** category name -> [id, units[]] built from the recorded inserts. */
function categoriesOf(calls: Call[]) {
  const byId = new Map<
    string,
    {
      name: string;
      icon: string;
      goal_type: string;
      units: Array<{ name: string; to_base: number | null; is_main: boolean }>;
    }
  >();
  const cats = insertsInto(calls, 'categories');
  // Each category insert returned `id-<index in the full call list>`; recover it the same way
  cats.forEach((c) => {
    const id = `id-${calls.indexOf(c)}`;
    const [, name, icon, , goalType] = c.params as string[];
    byId.set(id, { name, icon, goal_type: goalType, units: [] });
  });
  for (const u of insertsInto(calls, 'category_units')) {
    const [categoryId, name, toBase, isMain] = u.params as [string, string, number | null, boolean];
    byId.get(categoryId)?.units.push({ name, to_base: toBase, is_main: isMain });
  }
  return byId;
}

beforeEach(() => jest.clearAllMocks());

describe('seedDatabase (family seed)', () => {
  it('creates the five types with icon keys, goal types and their main units', async () => {
    const calls = await runSeed(seedDatabase);
    const cats = [...categoriesOf(calls).values()];

    expect(cats.map((c) => [c.name, c.icon, c.goal_type, c.units])).toEqual([
      ['Weight Loss', 'scale', 'measurement', [{ name: 'lbs', to_base: 1, is_main: true }]],
      [
        'Arabic Learning',
        'speech',
        'accumulation',
        [{ name: 'lectures', to_base: 1, is_main: true }],
      ],
      ['Fitness', 'pulse', 'accumulation', [{ name: 'minutes', to_base: 1, is_main: true }]],
      ['Quran', 'book', 'accumulation', [{ name: 'pages', to_base: 1, is_main: true }]],
      [
        'Professional Learning',
        'case',
        'accumulation',
        [{ name: 'hours', to_base: 1, is_main: true }],
      ],
    ]);
  });
});

describe('seedDemoDatabase', () => {
  it('gives every category exactly one main unit with rate 1 and no other rates', async () => {
    const calls = await runSeed(seedDemoDatabase);
    for (const cat of categoriesOf(calls).values()) {
      expect(cat.units.filter((u) => u.is_main)).toHaveLength(1);
      expect(cat.units[0].is_main).toBe(true);
      for (const u of cat.units) expect(u.to_base).toBe(u.is_main ? 1 : null);
    }
  });

  it("has a unit on its category for every unit its demo goals use, and no 'min'", async () => {
    const calls = await runSeed(seedDemoDatabase);
    const categories = categoriesOf(calls);

    const goalInserts = insertsInto(calls, 'goals');
    expect(goalInserts.length).toBeGreaterThan(0);
    const used = new Set<string>();
    for (const g of goalInserts) {
      const [, categoryId, , , , unit] = g.params as string[];
      const units = categories.get(categoryId)?.units.map((u) => u.name.toLowerCase());
      expect(units).toContain(unit.toLowerCase());
      used.add(unit);
    }
    expect(used.has('min')).toBe(false);
    expect(used.has('minutes')).toBe(true);
  });
});
