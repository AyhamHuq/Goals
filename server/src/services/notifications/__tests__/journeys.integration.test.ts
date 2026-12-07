/*
 * Runs the journeys' SQL against real Postgres: the goal count per period, the pause, and a lapse
 * and a planning journey end to end (real last-active date and goal facts).
 */
jest.mock('../../../db/pool', () => {
  const { createTestPool } = jest.requireActual('../../../test/db');
  return { pool: createTestPool() };
});
// The group's clock, so the dates here don't depend on the machine's TZ
jest.mock('../../../config', () => ({ ...jest.requireActual('../../../config'), config: { ...jest.requireActual('../../../config').config, timezone: 'America/New_York' } }));

import { pool } from '../../../db/pool';
import { runMigrations } from '../../../db/migrate';
import { cleanTestDb, teardownTestDb } from '../../../test/db';
import { lapseJourney } from '../triggers/lapseJourney';
import { planningJourney } from '../triggers/planningJourney';
import { countGoalsInPeriod, pauseReminders } from '../triggers/journeyQueries';
import type { PlannerUser } from '../types';

// 14:00 UTC on 10 Dec is 09:00 in the group's New York
const NOW = new Date('2026-12-10T14:00:00Z');

let groupId: string;

async function addMember(name: string) {
  const { rows } = await pool.query<{ id: string; created_at: Date }>(
    'INSERT INTO users (group_id, display_name) VALUES ($1, $2) RETURNING id, created_at',
    [groupId, name],
  );
  return rows[0];
}

async function addGoal(userId: string, period: string, extra: { status?: string; archived?: boolean; target?: number } = {}) {
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO goals (user_id, period_key, title, target_value, unit, frequency_type, status, is_archived)
     VALUES ($1, $2, 'Read', $3, 'pages', 'total', $4, $5) RETURNING id`,
    [userId, period, extra.target ?? 300, extra.status ?? 'active', extra.archived ?? false],
  );
  return rows[0].id;
}

async function pausedAt(userId: string) {
  const { rows } = await pool.query<{ reminders_paused_at: Date | null }>(
    'SELECT reminders_paused_at FROM users WHERE id = $1',
    [userId],
  );
  return rows[0].reminders_paused_at;
}

function plannerUser(id: string, createdAt: Date, overrides: Partial<PlannerUser> = {}): PlannerUser {
  return {
    id,
    groupId,
    displayName: 'Sam',
    timezone: 'America/New_York',
    localDate: '2026-12-10',
    localHour: 9,
    smartTiming: false,
    usualLogHour: null,
    reminderHour: 9,
    pushRemindersEnabled: true,
    remindersPausedAt: null,
    createdAt,
    ...overrides,
  };
}

beforeAll(async () => {
  await runMigrations();
});

beforeEach(async () => {
  // Truncating users cascades to groups, so each test starts from an empty database and its own group
  await cleanTestDb(pool);
  groupId = (await pool.query<{ id: string }>("INSERT INTO groups (name) VALUES ('A') RETURNING id")).rows[0].id;
});

afterAll(async () => {
  await pool.query('TRUNCATE TABLE notification_log, daily_completions, likes, users, groups CASCADE');
  await cleanTestDb(pool);
  await teardownTestDb(pool);
});

describe('countGoalsInPeriod', () => {
  it('counts active and pending goals of that month, not archived, rejected or other months', async () => {
    const m = await addMember('Sam');
    const other = await addMember('Other');
    await addGoal(m.id, '2026-12');
    await addGoal(m.id, '2026-12', { status: 'pending' });
    await addGoal(m.id, '2026-12', { status: 'rejected' });
    await addGoal(m.id, '2026-12', { archived: true });
    await addGoal(m.id, '2026-11');
    await addGoal(other.id, '2026-12');

    expect(await countGoalsInPeriod(m.id, '2026-12')).toBe(2);
    expect(await countGoalsInPeriod(m.id, '2026-11')).toBe(1);
    expect(await countGoalsInPeriod(m.id, '2027-01')).toBe(0);
  });
});

describe('pauseReminders', () => {
  it('sets reminders_paused_at once and never moves it', async () => {
    const m = await addMember('Sam');
    expect(await pausedAt(m.id)).toBeNull();

    expect(await pauseReminders(m.id, NOW)).toBe(true);
    expect((await pausedAt(m.id))?.toISOString()).toBe(NOW.toISOString());

    expect(await pauseReminders(m.id, new Date('2026-12-11T14:00:00Z'))).toBe(false);
    expect((await pausedAt(m.id))?.toISOString()).toBe(NOW.toISOString());
  });
});

describe('lapse journey against the database', () => {
  async function logOn(goalId: string, loggedFor: string) {
    await pool.query("INSERT INTO progress_entries (goal_id, value, logged_for) VALUES ($1, 10, $2)", [goalId, loggedFor]);
  }

  it('day 3: a push for the smallest log, keyed to the first quiet day', async () => {
    const m = await addMember('Sam');
    const goal = await addGoal(m.id, '2026-12');
    await logOn(goal, '2026-12-07');

    const [msg] = await lapseJourney.build(plannerUser(m.id, m.created_at), NOW);
    expect(msg).toMatchObject({ kind: 'lapse_d3', channel: 'push', dedupeKey: 'lapse:2026-12-08:d3' });
    expect(msg.url).toContain(`/?log=${goal}&amount=`);
    expect(await pausedAt(m.id)).toBeNull();
  });

  it('a close-out counts as active, so a member who only closes out days is not lapsing', async () => {
    const m = await addMember('Sam');
    const goal = await addGoal(m.id, '2026-12');
    await logOn(goal, '2026-12-01');
    await pool.query("INSERT INTO daily_completions (user_id, completed_date) VALUES ($1, '2026-12-09')", [m.id]);
    expect(await lapseJourney.build(plannerUser(m.id, m.created_at), NOW)).toEqual([]);
  });

  it('never logged: nothing', async () => {
    const m = await addMember('Sam');
    await addGoal(m.id, '2026-12');
    expect(await lapseJourney.build(plannerUser(m.id, m.created_at), NOW)).toEqual([]);
  });

  it('day 14: the email message, and the member is paused', async () => {
    const m = await addMember('Sam');
    const goal = await addGoal(m.id, '2026-11');
    await logOn(goal, '2026-11-26');

    const [msg] = await lapseJourney.build(plannerUser(m.id, m.created_at), NOW);
    expect(msg).toMatchObject({ kind: 'lapse_d14', channel: 'email', dedupeKey: 'lapse:2026-11-27:d14' });
    expect(msg.email?.subject).toBeTruthy();
    expect(await pausedAt(m.id)).not.toBeNull();
  });
});

describe('planning journey against the database', () => {
  it('the 3rd with no goals this month names last month\'s goals', async () => {
    const m = await addMember('Sam');
    await addGoal(m.id, '2026-11', { target: 300 });
    // 19:00 on 3 Dec in New York
    const now = new Date('2026-12-04T00:00:00Z');

    const messages = await planningJourney.build(
      plannerUser(m.id, new Date('2026-06-01T00:00:00Z'), { localDate: '2026-12-03', localHour: 19 }),
      now,
    );
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ kind: 'planning_no_goals', dedupeKey: 'planning:2026-12:no_goals' });
    expect(messages[0].body).toContain('300');
  });

  it('nothing once they set a December goal', async () => {
    const m = await addMember('Sam');
    await addGoal(m.id, '2026-11');
    await addGoal(m.id, '2026-12');
    const messages = await planningJourney.build(
      plannerUser(m.id, new Date('2026-06-01T00:00:00Z'), { localDate: '2026-12-03', localHour: 19 }),
      new Date('2026-12-04T00:00:00Z'),
    );
    expect(messages).toEqual([]);
  });

  it('three days before the month ends, a member with goals gets the month-end push', async () => {
    const m = await addMember('Sam');
    await addGoal(m.id, '2026-11');
    // 19:00 on 27 Nov in New York
    const messages = await planningJourney.build(
      plannerUser(m.id, new Date('2026-06-01T00:00:00Z'), { localDate: '2026-11-27', localHour: 19 }),
      new Date('2026-11-28T00:00:00Z'),
    );
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ kind: 'planning_month_end', dedupeKey: 'planning:2026-11:month_end' });
  });
});
