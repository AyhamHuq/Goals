/*
 * The progress hook's SQL against real Postgres, with real facts and the real composer: what a log
 * does to a goal's percentage (a sum, or the latest reading), the pause it clears, and whose rows
 * it never touches. Only deliver() is stubbed, to see what would be sent.
 */
jest.mock('../../../db/pool', () => {
  const { createTestPool } = jest.requireActual('../../../test/db');
  return { pool: createTestPool() };
});
jest.mock('../dispatcher', () => ({ deliver: jest.fn().mockResolvedValue({ outcome: 'sent' }) }));

import { pool } from '../../../db/pool';
import { runMigrations } from '../../../db/migrate';
import { cleanTestDb, teardownTestDb } from '../../../test/db';
import { deliver } from '../dispatcher';
import { onProgressLogged } from '../progressHook';

const mockDeliver = deliver as jest.Mock;

// Noon UTC on Dec 17 2026 is still Dec 17 from Hawaii to India: day 17 of 31, 14 days left
const NOW = new Date('2026-12-17T17:00:00Z');

let group: string;
let omar: string;
let layla: string;

async function addMember(name: string, paused = false) {
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO users (group_id, display_name, reminders_paused_at)
     VALUES ($1, $2, $3) RETURNING id`,
    [group, name, paused ? '2026-12-01T00:00:00Z' : null],
  );
  return rows[0].id;
}

async function addGoal(userId: string, fields: { target: number; type?: string; start?: number; period?: string; status?: string }) {
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO goals (user_id, period_key, title, target_value, unit, frequency_type, goal_type, start_value, status)
     VALUES ($1, $2, 'Goal', $3, 'miles', 'total', $4, $5, $6) RETURNING id`,
    [userId, fields.period ?? '2026-12', fields.target, fields.type ?? 'accumulation', fields.start ?? null, fields.status ?? 'active'],
  );
  return rows[0].id;
}

async function addEntry(goalId: string, value: number, loggedFor: string) {
  const { rows } = await pool.query<{ id: string }>(
    'INSERT INTO progress_entries (goal_id, value, logged_for) VALUES ($1, $2, $3) RETURNING id',
    [goalId, value, loggedFor],
  );
  return rows[0].id;
}

const pausedAt = async (userId: string) =>
  (await pool.query('SELECT reminders_paused_at FROM users WHERE id = $1', [userId])).rows[0].reminders_paused_at;

beforeAll(async () => {
  await runMigrations();
});

beforeEach(async () => {
  await cleanTestDb(pool);
  mockDeliver.mockClear();
  group = (await pool.query<{ id: string }>("INSERT INTO groups (name) VALUES ('A') RETURNING id")).rows[0].id;
  omar = await addMember('Omar', true);
  layla = await addMember('Layla', true);
});

afterAll(async () => {
  await cleanTestDb(pool);
  await teardownTestDb(pool);
});

describe('onProgressLogged against Postgres', () => {
  it('sends the 50% milestone when a sum crosses half, and clears only this member\'s pause', async () => {
    const goal = await addGoal(omar, { target: 100 });
    await addEntry(goal, 40, '2026-12-10');
    const entry = await addEntry(goal, 15, '2026-12-17');

    await onProgressLogged({ userId: omar, goalId: goal, entryId: entry, value: 15 }, NOW);

    expect(mockDeliver).toHaveBeenCalledTimes(1);
    const [userId, msg] = mockDeliver.mock.calls[0];
    expect(userId).toBe(omar);
    expect(msg).toMatchObject({ kind: 'milestone', dedupeKey: `milestone:${goal}:50`, goalId: goal });
    expect(msg.title).toBe('Halfway on Goal: 55 of 100 miles');
    expect(await pausedAt(omar)).toBeNull();
    expect(await pausedAt(layla)).not.toBeNull();
  });

  it('sends only the highest of several thresholds, then "finished early" with days left', async () => {
    const goal = await addGoal(omar, { target: 100 });
    await addEntry(goal, 20, '2026-12-05');
    const big = await addEntry(goal, 65, '2026-12-17');
    await onProgressLogged({ userId: omar, goalId: goal, entryId: big, value: 65 }, NOW);
    expect(mockDeliver.mock.calls.map(([, m]) => m.dedupeKey)).toEqual([`milestone:${goal}:80`]);

    const finish = await addEntry(goal, 20, '2026-12-17');
    await onProgressLogged({ userId: omar, goalId: goal, entryId: finish, value: 20 }, NOW);
    expect(mockDeliver.mock.calls[1][1]).toMatchObject({ kind: 'finished_early', dedupeKey: `finished_early:${goal}` });
    expect(mockDeliver.mock.calls[1][1].title).toBe('Goal done with 14 days to spare');
  });

  it('sends nothing for a log that stays inside a band', async () => {
    const goal = await addGoal(omar, { target: 100 });
    await addEntry(goal, 60, '2026-12-05');
    const entry = await addEntry(goal, 10, '2026-12-17');
    await onProgressLogged({ userId: omar, goalId: goal, entryId: entry, value: 10 }, NOW);
    expect(mockDeliver).not.toHaveBeenCalled();
  });

  it('judges a measurement goal by the latest reading, against the one before it', async () => {
    // Start 80, target 70: 78 is 20% of the way, 74 is 60%
    const goal = await addGoal(omar, { target: 70, type: 'measurement', start: 80 });
    await addEntry(goal, 78, '2026-12-10');
    const reading = await addEntry(goal, 74, '2026-12-17');
    await onProgressLogged({ userId: omar, goalId: goal, entryId: reading, value: 74 }, NOW);
    expect(mockDeliver.mock.calls[0][1]).toMatchObject({ kind: 'milestone', dedupeKey: `milestone:${goal}:50` });
  });

  it('counts a first reading as moving from the start value', async () => {
    const goal = await addGoal(omar, { target: 70, type: 'measurement', start: 80 });
    const reading = await addEntry(goal, 74, '2026-12-17');
    await onProgressLogged({ userId: omar, goalId: goal, entryId: reading, value: 74 }, NOW);
    expect(mockDeliver.mock.calls[0][1].dedupeKey).toBe(`milestone:${goal}:50`);
  });

  it('ignores an entry dated in the future, and a past month\'s goal', async () => {
    const goal = await addGoal(omar, { target: 100 });
    const future = await addEntry(goal, 90, '2026-12-25');
    await onProgressLogged({ userId: omar, goalId: goal, entryId: future, value: 90 }, NOW);

    const old = await addGoal(omar, { target: 100, period: '2026-11' });
    const backfill = await addEntry(old, 90, '2026-11-20');
    await onProgressLogged({ userId: omar, goalId: old, entryId: backfill, value: 90 }, NOW);

    expect(mockDeliver).not.toHaveBeenCalled();
  });

  it('never sends for a goal that is not the member\'s own or not active, but still clears the pause', async () => {
    const theirs = await addGoal(layla, { target: 100 });
    const entry = await addEntry(theirs, 60, '2026-12-17');
    await onProgressLogged({ userId: omar, goalId: theirs, entryId: entry, value: 60 }, NOW);

    const pending = await addGoal(omar, { target: 100, status: 'pending' });
    const other = await addEntry(pending, 60, '2026-12-17');
    await onProgressLogged({ userId: omar, goalId: pending, entryId: other, value: 60 }, NOW);

    expect(mockDeliver).not.toHaveBeenCalled();
    expect(await pausedAt(omar)).toBeNull();
    expect(await pausedAt(layla)).not.toBeNull();
  });

  it('treats a correction as a log for the pause but never a milestone', async () => {
    const goal = await addGoal(omar, { target: 100 });
    await addEntry(goal, 60, '2026-12-10');
    const correction = await addEntry(goal, -5, '2026-12-17');
    await onProgressLogged({ userId: omar, goalId: goal, entryId: correction, value: -5 }, NOW);
    expect(mockDeliver).not.toHaveBeenCalled();
    expect(await pausedAt(omar)).toBeNull();
  });
});
