/*
 * What a schedule changes about notifications, against real Postgres with the real facts and
 * composer: rest days get no check-in, and a reading goal with turning points marks those instead
 * of percentages. Only deliver() is stubbed.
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
import { goalFacts, pickFocusGoal } from '../facts';
import { onProgressLogged } from '../progressHook';
import { paceCheckin } from '../triggers/paceCheckin';
import type { PlannerUser } from '../types';

const mockDeliver = deliver as jest.Mock;

// Wednesday, Feb 10 2027
const WEDNESDAY = '2027-02-10';
const NOW = new Date(`${WEDNESDAY}T17:00:00Z`);

let me: string;
let groupId: string;

interface GoalOver {
  start?: string;
  end?: string;
  target?: number;
  frequency?: string;
  type?: string;
  startValue?: number | null;
  unit?: string;
  schedule?: Record<string, unknown> | null;
}

async function addGoal(over: GoalOver = {}) {
  const schedule = over.schedule && {
    front_load: 0,
    weekdays: null,
    month_amounts: null,
    days_off: [],
    phases: [],
    ...over.schedule,
  };
  const start = over.start ?? '2027-02-01';
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO goals (user_id, period_key, title, target_value, unit, frequency_type, goal_type, start_value,
                        start_date, end_date, schedule)
     VALUES ($1, $2, 'Weight', $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
    [
      me,
      start.slice(0, 7),
      over.target ?? 280,
      over.unit ?? 'pages',
      over.frequency ?? 'total',
      over.type ?? 'accumulation',
      over.startValue ?? null,
      start,
      over.end ?? '2027-02-28',
      schedule ? JSON.stringify(schedule) : null,
    ],
  );
  return rows[0].id;
}

async function log(goalId: string, value: number, day = WEDNESDAY) {
  const { rows } = await pool.query<{ id: string }>(
    'INSERT INTO progress_entries (goal_id, value, logged_for) VALUES ($1, $2, $3) RETURNING id',
    [goalId, value, day],
  );
  await onProgressLogged({ userId: me, goalId, entryId: rows[0].id, value }, NOW);
}

const sent = () => mockDeliver.mock.calls.map((c) => c[1]);

beforeAll(async () => {
  await runMigrations();
});

beforeEach(async () => {
  await cleanTestDb(pool);
  mockDeliver.mockClear();
  groupId = (await pool.query("INSERT INTO groups (name) VALUES ('A') RETURNING id")).rows[0].id;
  me = (await pool.query("INSERT INTO users (group_id, display_name) VALUES ($1, 'Omar') RETURNING id", [groupId])).rows[0].id;
});

afterAll(async () => {
  await cleanTestDb(pool);
  await teardownTestDb(pool);
});

// Monday and Thursday only, so Wednesday is a rest day and Thursday is not
const MON_THU = { weekdays: [1, 4] };

const planner = (localDate: string): PlannerUser => ({
  id: me,
  groupId,
  displayName: 'Omar',
  timezone: 'Pacific/Auckland',
  localDate,
  localHour: 20,
  smartTiming: false,
  usualLogHour: null,
  reminderHour: 20,
  pushRemindersEnabled: true,
  remindersPausedAt: null,
  createdAt: new Date('2027-01-01T00:00:00Z'),
});

describe('rest days', () => {
  it('marks a goal resting on the member\'s own day, not the day it is paced on', async () => {
    await addGoal({ schedule: MON_THU });
    expect((await goalFacts(me, WEDNESDAY))[0]).toMatchObject({ restDay: true });
    expect((await goalFacts(me, WEDNESDAY, { memberDay: '2027-02-11' }))[0]).toMatchObject({ restDay: false });
  });

  it('sends no check-in when every goal is resting, and names a goal that is not', async () => {
    await addGoal({ schedule: MON_THU });
    expect(await paceCheckin.build(planner(WEDNESDAY), NOW)).toEqual([]);
    // A day ahead of the group clock: already Thursday for this member
    expect(await paceCheckin.build(planner('2027-02-11'), NOW)).toHaveLength(1);

    const everyDay = await addGoal({ target: 100 });
    const [message] = await paceCheckin.build(planner(WEDNESDAY), NOW);
    expect(message.goalId).toBe(everyDay);
    expect(pickFocusGoal(await goalFacts(me, WEDNESDAY))?.goalId).toBe(everyDay);
  });

  it('gives the plan\'s own amount for the day of a scheduled goal', async () => {
    // 280 pages over 28 days, aggressive: about 19 on the 1st, 13 by the 10th
    await addGoal({ schedule: { front_load: 1 } });
    const [facts] = await goalFacts(me, WEDNESDAY);
    expect(facts.plannedToday).toBeCloseTo(13.21, 1);
    await addGoal();
    expect((await goalFacts(me, WEDNESDAY))[1].plannedToday).toBeUndefined();
  });
});

describe('milestones of a reading goal with turning points', () => {
  const cutThenBulk = () =>
    addGoal({
      start: '2027-01-01',
      end: '2027-07-31',
      type: 'measurement',
      unit: 'lbs',
      startValue: 158,
      target: 160,
      schedule: { phases: [{ until: '2027-03-31', reading: 150 }] },
    });

  it('sends nothing at halfway, and one when the turning point is reached', async () => {
    const goal = await cutThenBulk();
    await log(goal, 153, '2027-02-08');
    expect(sent()).toEqual([]);

    await log(goal, 150);
    expect(sent()).toEqual([
      expect.objectContaining({
        kind: 'milestone',
        dedupeKey: `milestone:${goal}:turn:0`,
        title: 'Weight: you reached 150 lbs',
        body: 'Down to 150. Next: up to 160 by Jul 31.',
      }),
    ]);

    mockDeliver.mockClear();
    await log(goal, 149.5);
    expect(sent()).toEqual([]);
  });

  it('sends the finish at the target of the last part', async () => {
    const goal = await cutThenBulk();
    await pool.query("UPDATE goals SET schedule = jsonb_set(schedule, '{phases,0,until}', '\"2027-01-31\"') WHERE id = $1", [goal]);
    await log(goal, 156);
    expect(sent()).toEqual([]);
    await log(goal, 160);
    expect(sent()).toEqual([expect.objectContaining({ kind: 'finished_early', dedupeKey: `finished_early:${goal}` })]);
  });
});

it('quotes a daily goal\'s whole target in its milestone, not the amount per day', async () => {
  const goal = await addGoal({ frequency: 'daily', target: 5 });
  await log(goal, 80);
  expect(sent()).toEqual([expect.objectContaining({ title: 'Halfway on Weight: 80 of 140 pages' })]);
});
