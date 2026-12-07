/*
 * Runs the facts SQL against real Postgres: a member with every kind of goal, plus a second group
 * whose rows must never show up.
 */
jest.mock('../../../db/pool', () => {
  const { createTestPool } = jest.requireActual('../../../test/db');
  return { pool: createTestPool() };
});

import { pool } from '../../../db/pool';
import { runMigrations } from '../../../db/migrate';
import { cleanTestDb, teardownTestDb } from '../../../test/db';
import { familyFinishes, goalFacts, loggedToday, pickFocusGoal, streakFacts } from '../facts';
import { compose } from '../composer';

// Dec 17 2026 is day 17 of 31
const TODAY = '2026-12-17';

let groupA: string;
let groupB: string;
let omar: string;
let layla: string;
let adam: string;
let sam: string;
let zed: string;

async function addMember(groupId: string, name: string, createdAt: string) {
  const { rows } = await pool.query<{ id: string }>(
    'INSERT INTO users (group_id, display_name, created_at) VALUES ($1, $2, $3) RETURNING id',
    [groupId, name, createdAt],
  );
  return rows[0].id;
}

async function addGoal(
  userId: string,
  fields: {
    title: string;
    target: number;
    unit: string;
    frequency?: string;
    type?: string;
    start?: number | null;
    period?: string;
    status?: string;
    archived?: boolean;
    categoryId?: string | null;
  },
) {
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO goals (user_id, period_key, title, target_value, unit, frequency_type, goal_type, start_value, status, is_archived, category_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
    [
      userId,
      fields.period ?? '2026-12',
      fields.title,
      fields.target,
      fields.unit,
      fields.frequency ?? 'total',
      fields.type ?? 'accumulation',
      fields.start ?? null,
      fields.status ?? 'active',
      fields.archived ?? false,
      fields.categoryId ?? null,
    ],
  );
  return rows[0].id;
}

async function entry(goalId: string, value: number, loggedFor: string, extra: { createdAt?: string; unit?: string; typed?: number } = {}) {
  await pool.query(
    `INSERT INTO progress_entries (goal_id, value, logged_for, created_at, logged_unit, logged_value)
     VALUES ($1, $2, $3, COALESCE($4::timestamptz, NOW()), $5, $6)`,
    [goalId, value, loggedFor, extra.createdAt ?? null, extra.unit ?? null, extra.typed ?? null],
  );
}

beforeAll(async () => {
  await runMigrations();
  await cleanTestDb(pool);
  await pool.query('TRUNCATE TABLE notification_log, daily_completions, likes CASCADE');
  groupA = (await pool.query<{ id: string }>("INSERT INTO groups (name) VALUES ('A') RETURNING id")).rows[0].id;
  groupB = (await pool.query<{ id: string }>("INSERT INTO groups (name) VALUES ('B') RETURNING id")).rows[0].id;
  omar = await addMember(groupA, 'Omar', '2026-11-01');
  layla = await addMember(groupA, 'Layla', '2026-11-02');
  adam = await addMember(groupA, 'Adam', '2026-11-03');
  sam = await addMember(groupA, 'Sam', '2026-11-04');
  zed = await addMember(groupB, 'Zed', '2026-11-05');

  // A category whose units convert: 1 juz = 20 pages
  const cat = (
    await pool.query<{ id: string }>(
      "INSERT INTO categories (group_id, name, icon, sort_order, goal_type) VALUES ($1, 'Reading', 'book', 0, 'accumulation') RETURNING id",
      [groupA],
    )
  ).rows[0].id;
  await pool.query(
    "INSERT INTO category_units (category_id, name, to_base, is_main, sort_order) VALUES ($1, 'pages', 1, TRUE, 0), ($1, 'juz', 20, FALSE, 1)",
    [cat],
  );

  // Omar: reading (behind, converted entry), running (ahead), prayer (daily, on pace), weight (measurement, behind)
  const reading = await addGoal(omar, { title: 'Read 310 pages', target: 310, unit: 'pages', categoryId: cat });
  await entry(reading, 130, '2026-12-05');
  await entry(reading, 20, '2026-12-10', { unit: 'juz', typed: 1 }); // 1 juz = 20 pages, stored as 20
  await entry(reading, 50, '2026-12-18'); // tomorrow: not counted yet

  const running = await addGoal(omar, { title: 'Run 100 miles', target: 100, unit: 'miles' });
  await entry(running, 70, '2026-12-12');

  const prayer = await addGoal(omar, { title: 'Pray on time', target: 30, unit: 'minutes', frequency: 'daily' });
  await entry(prayer, 510, '2026-12-17');

  const weight = await addGoal(omar, { title: 'Get from 192 to 185 lbs', target: 185, unit: 'lbs', type: 'measurement', start: 192 });
  await entry(weight, 190, '2026-12-03');
  await entry(weight, 189, '2026-12-14');

  // Left out: another month, waiting for approval, archived
  const hidden = [
    { title: 'Old month', target: 10, unit: 'pages', period: '2026-11' },
    { title: 'Pending', target: 10, unit: 'pages', status: 'pending' },
    { title: 'Archived', target: 10, unit: 'pages', archived: true },
  ];
  for (const h of hidden) await entry(await addGoal(omar, h), 1, '2026-12-01');

  // Family: Layla finishes a goal today, Adam finished one earlier this month, Sam is mid-way
  const laylaGoal = await addGoal(layla, { title: 'Run 10 miles', target: 10, unit: 'miles' });
  await entry(laylaGoal, 6, '2026-12-10');
  await entry(laylaGoal, 5, TODAY);
  const laylaOther = await addGoal(layla, { title: 'Read', target: 100, unit: 'pages' });
  await entry(laylaOther, 100, TODAY);
  const adamGoal = await addGoal(adam, { title: 'Run 10 miles', target: 10, unit: 'miles' });
  await entry(adamGoal, 10, '2026-12-09');
  await entry(adamGoal, 1, TODAY); // already done: today's entry is not what finished it
  const samGoal = await addGoal(sam, { title: 'Run 10 miles', target: 10, unit: 'miles' });
  await entry(samGoal, 9, TODAY);
  const zedGoal = await addGoal(zed, { title: 'Run 10 miles', target: 10, unit: 'miles' });
  await entry(zedGoal, 10, TODAY);
  // A measurement goal reaching its target today counts too
  const adamWeight = await addGoal(adam, { title: 'Weight', target: 185, unit: 'lbs', type: 'measurement', start: 192 });
  await entry(adamWeight, 190, '2026-12-05');
  await entry(adamWeight, 185, TODAY);

  await pool.query("INSERT INTO daily_completions (user_id, completed_date) VALUES ($1, '2026-12-16'), ($1, '2026-12-17')", [omar]);
});

afterAll(async () => {
  await pool.query('TRUNCATE TABLE notification_log, daily_completions, likes, users, groups CASCADE');
  await cleanTestDb(pool);
  await teardownTestDb(pool);
});

describe('goalFacts', () => {
  it("returns the member's active goals for the month, oldest first, ignoring later days", async () => {
    const facts = await goalFacts(omar, TODAY);
    expect(facts.map((f) => f.title)).toEqual(['Read 310 pages', 'Run 100 miles', 'Pray on time', 'Get from 192 to 185 lbs']);
  });

  it('a behind accumulation goal: progress, pace, what puts it back, days left (converted entries count)', async () => {
    const [reading] = await goalFacts(omar, TODAY);
    // 130 + 20 (1 juz stored in pages) = 150; expected 310 * 17/31 = 170
    expect(reading).toMatchObject({
      title: 'Read 310 pages',
      categoryName: 'Reading',
      unit: 'pages',
      frequencyType: 'total',
      goalType: 'accumulation',
      target: 310,
      done: 150,
      paceDelta: -20,
      neededToday: 20,
      daysLeft: 14,
    });
    expect(reading.percentage).toBeCloseTo(48.39, 1);
    expect(reading.requiredPerDay).toBeCloseTo(160 / 15, 1);
    expect(reading.paceGapPct).toBeCloseTo(6.45, 1);
  });

  it('an ahead goal needs nothing today', async () => {
    const running = (await goalFacts(omar, TODAY))[1];
    expect(running).toMatchObject({ title: 'Run 100 miles', done: 70, neededToday: 0 });
    expect(running.paceDelta).toBeGreaterThan(0);
    expect(running.categoryName).toBeNull();
    expect(running.paceGapPct).toBe(0);
  });

  it('a daily goal exactly on pace has no gap', async () => {
    const prayer = (await goalFacts(omar, TODAY))[2];
    expect(prayer).toMatchObject({ frequencyType: 'daily', done: 510, paceDelta: 0, neededToday: 0 });
  });

  it('a measurement goal is paced from its start value toward the target', async () => {
    const weight = (await goalFacts(omar, TODAY))[3];
    // expected 192 - 7 * 17/31 = 188.16; latest reading 189, so 0.84 lbs behind
    expect(weight).toMatchObject({ goalType: 'measurement', done: 189, daysLeft: 14 });
    expect(weight.paceDelta).toBeCloseTo(-0.84, 1);
    expect(weight.neededToday).toBe(0.9);
    expect(weight.paceGapPct).toBeCloseTo(12, 0);
  });

  it('counts only what was logged up to the date given', async () => {
    const [early] = await goalFacts(omar, '2026-12-06');
    expect(early.done).toBe(130);
    expect(early.daysLeft).toBe(25);
  });

  it('is empty for a member with no goals this month', async () => {
    expect(await goalFacts(sam, '2027-01-05')).toEqual([]);
  });

  it('feeds the composer: the focus goal is the one furthest behind', async () => {
    const focus = pickFocusGoal(await goalFacts(omar, TODAY));
    expect(focus?.title).toBe('Get from 192 to 185 lbs');
    const message = compose('pace_checkin', { goal: focus!, localDate: TODAY, localHour: 19 });
    // No category on this goal, so the composer names it by its title
    expect(message.title).toBe('Get from 192 to 185 lbs: 0.8 lbs off pace');
  });
});

describe('streakFacts', () => {
  it('wraps getUserStreak as of the date', async () => {
    expect(await streakFacts(omar, TODAY)).toEqual({ streak: 2 });
    // Three days after Omar's last log and close-out: over, whether close-outs alone or any log counts
    expect(await streakFacts(omar, '2026-12-21')).toEqual({ streak: 0 });
    // Sam's only log is today's, so a week earlier there is no streak under either rule
    expect(await streakFacts(sam, '2026-12-10')).toEqual({ streak: 0 });
  });
});

describe('loggedToday', () => {
  it("uses the member's clock for created_at, and counts a close-out", async () => {
    const goalId = await addGoal(sam, { title: 'Late log', target: 10, unit: 'pages', period: '2027-02' });
    // 02:30 UTC on Feb 11 is 21:30 on Feb 10 in New York and 11:30 on Feb 11 in Tokyo
    await entry(goalId, 1, '2027-02-10', { createdAt: '2027-02-11T02:30:00Z' });
    expect(await loggedToday(sam, '2027-02-10', 'America/New_York')).toBe(true);
    expect(await loggedToday(sam, '2027-02-11', 'America/New_York')).toBe(false);
    expect(await loggedToday(sam, '2027-02-11', 'Asia/Tokyo')).toBe(true);
    expect(await loggedToday(sam, '2027-02-10', 'Asia/Tokyo')).toBe(false);

    await pool.query("INSERT INTO daily_completions (user_id, completed_date) VALUES ($1, '2027-03-01')", [sam]);
    expect(await loggedToday(sam, '2027-03-01', 'UTC')).toBe(true);
  });
});

describe('familyFinishes', () => {
  it('lists members who finished a goal today, not the one asking, not other groups', async () => {
    const finishers = await familyFinishes(groupA, TODAY, omar);
    expect(finishers.map((f) => f.displayName)).toEqual(['Layla', 'Adam']);
    expect(finishers[0].goalTitles).toEqual(['Run 10 miles', 'Read']);
    expect(finishers[1].goalTitles).toEqual(['Weight']);
  });

  it('leaves out the member it is excluding', async () => {
    const finishers = await familyFinishes(groupA, TODAY, layla);
    expect(finishers.map((f) => f.displayName)).toEqual(['Adam']);
  });

  it('is empty on a day nobody finished anything', async () => {
    expect(await familyFinishes(groupA, '2026-12-16', omar)).toEqual([]);
    expect(await familyFinishes(groupB, '2026-12-17', zed)).toEqual([]);
  });

  it('composes into the copy', async () => {
    const finishers = await familyFinishes(groupA, TODAY, omar);
    expect(compose('family_finishes', { finishers: finishers.map((f) => f.displayName) }).title).toBe('Layla and Adam finished today');
  });
});
