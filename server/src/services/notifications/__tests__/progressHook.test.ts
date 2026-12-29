jest.mock('../../../db/pool', () => ({ pool: { query: jest.fn() } }));
jest.mock('../../../config', () => ({ config: { timezone: 'America/New_York' } }));
jest.mock('../dispatcher', () => ({ deliver: jest.fn().mockResolvedValue({ outcome: 'sent', nid: 'n1' }) }));
jest.mock('../facts', () => ({ goalFacts: jest.fn() }));

import { pool } from '../../../db/pool';
import { deliver } from '../dispatcher';
import { goalFacts } from '../facts';
import { crossedThreshold, onProgressLogged } from '../progressHook';
import type { GoalFacts } from '../types';

const mockQuery = pool.query as jest.Mock;
const mockDeliver = deliver as jest.Mock;
const mockFacts = goalFacts as jest.Mock;

// 15:00 UTC on 2026-12-06: Dec 6 in New York, already Dec 7 (01:30) in Kolkata
const NOW = new Date('2026-12-06T20:00:00Z');
const USER = 'u1';
const GOAL = 'g1';
const ENTRY = 'e1';

interface GoalRowOver {
  goal_type?: string;
  frequency_type?: string;
  target_value?: string;
  start_value?: string | null;
  start_date?: string;
  end_date?: string;
  timezone?: string | null;
  before_value?: string | null;
  after_value?: string | null;
}

/** Answers the hook's two queries by what they are for, and remembers the calls. */
function world(over: GoalRowOver | null = {}, pausedCleared = 0) {
  mockQuery.mockImplementation(async (sql: string) => {
    if (/UPDATE users SET reminders_paused_at = NULL/.test(sql)) return { rows: [], rowCount: pausedCleared };
    if (/FROM goals g/.test(sql)) {
      if (over === null) return { rows: [] };
      return {
        rows: [
          {
            goal_type: 'accumulation',
            frequency_type: 'total',
            target_value: '100',
            start_value: null,
            start_date: '2026-12-01',
            end_date: '2026-12-31',
            timezone: null,
            before_value: '40',
            after_value: '55',
            ...over,
          },
        ],
      };
    }
    return { rows: [] };
  });
}

const facts = (over: Partial<GoalFacts> = {}): GoalFacts => ({
  goalId: GOAL,
  title: 'Run 100 miles',
  categoryName: 'Running',
  unit: 'miles',
  frequencyType: 'total',
  goalType: 'accumulation',
  target: 100,
  done: 55,
  percentage: 55,
  paceDelta: 2,
  neededToday: 0,
  daysLeft: 25,
  requiredPerDay: 2,
  paceGapPct: 0,
  ...over,
});

const log = (value = 15) => onProgressLogged({ userId: USER, goalId: GOAL, entryId: ENTRY, value }, NOW);

beforeEach(() => {
  mockQuery.mockReset();
  mockDeliver.mockClear();
  mockFacts.mockReset();
  mockFacts.mockResolvedValue([facts()]);
});

describe('crossedThreshold', () => {
  it.each([
    [0, 49, null],
    [40, 55, 50],
    [50, 60, null], // already past 50
    [49.9, 50, 50],
    [40, 85, 80], // 50 and 80 at once: the highest
    [10, 100, 100],
    [79, 130, 100],
    [95, 100, 100],
    [100, 120, null],
    [60, 55, null], // a correction down
  ])('from %s%% to %s%% crosses %s', (before, after, expected) => {
    expect(crossedThreshold(before, after)).toBe(expected);
  });
});

describe('onProgressLogged', () => {
  it('clears the lapse pause on any log, scoped to the member and only when set', async () => {
    world({ before_value: '40', after_value: '45' });
    await log();
    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toMatch(/UPDATE users SET reminders_paused_at = NULL/);
    expect(sql).toMatch(/reminders_paused_at IS NOT NULL/);
    expect(params).toEqual([USER]);
  });

  it('sends a milestone when a log crosses 50%', async () => {
    world();
    await log();
    expect(mockDeliver).toHaveBeenCalledTimes(1);
    const [userId, msg] = mockDeliver.mock.calls[0];
    expect(userId).toBe(USER);
    expect(msg).toMatchObject({
      kind: 'milestone',
      channel: 'push',
      dedupeKey: `milestone:${GOAL}:50`,
      goalId: GOAL,
      url: '/',
    });
    expect(msg.title).toBe('Halfway on Running: 55 of 100 miles');
    expect(msg.sentFor).toBe('2026-12-06');
  });

  it('measures the goal on the group clock: this month, as of today in the group zone', async () => {
    world();
    await log();
    const [sql, params] = mockQuery.mock.calls[1];
    expect(sql).toMatch(/g\.user_id = \$2/);
    expect(sql).toMatch(/pe\.id <> \$4/);
    expect(params).toEqual([GOAL, USER, '2026-12-06', ENTRY]);
    expect(mockFacts).toHaveBeenCalledWith(USER, '2026-12-06');
  });

  it('sends only the highest threshold when one log crosses several', async () => {
    world({ before_value: '45', after_value: '85' });
    mockFacts.mockResolvedValue([facts({ done: 85, percentage: 85 })]);
    await log(40);
    expect(mockDeliver).toHaveBeenCalledTimes(1);
    expect(mockDeliver.mock.calls[0][1].dedupeKey).toBe(`milestone:${GOAL}:80`);
  });

  it('sends nothing when no threshold is crossed', async () => {
    world({ before_value: '51', after_value: '60' });
    await log(9);
    expect(mockDeliver).not.toHaveBeenCalled();
    expect(mockFacts).not.toHaveBeenCalled();
  });

  it('sends "finished early" instead of the 100% milestone when days are left', async () => {
    world({ before_value: '85', after_value: '100' });
    mockFacts.mockResolvedValue([facts({ done: 100, percentage: 100, daysLeft: 9 })]);
    await log(15);
    expect(mockDeliver).toHaveBeenCalledTimes(1);
    const [, msg] = mockDeliver.mock.calls[0];
    expect(msg).toMatchObject({ kind: 'finished_early', dedupeKey: `finished_early:${GOAL}`, goalId: GOAL });
    expect(msg.title).toBe('Running done with 9 days to spare');
    expect(msg.actions).toEqual([{ action: 'open', title: 'Add a stretch goal' }]);
  });

  it('sends the 100% milestone on the last day of the month', async () => {
    world({ before_value: '85', after_value: '100' });
    mockFacts.mockResolvedValue([facts({ done: 100, percentage: 100, daysLeft: 0 })]);
    await log(15);
    expect(mockDeliver.mock.calls[0][1]).toMatchObject({ kind: 'milestone', dedupeKey: `milestone:${GOAL}:100` });
  });

  it.each([0, -5])('never sends a milestone for a correction of %s, but still clears the pause', async (value) => {
    world();
    await log(value);
    expect(mockQuery).toHaveBeenCalledTimes(1);
    expect(mockQuery.mock.calls[0][0]).toMatch(/reminders_paused_at/);
    expect(mockDeliver).not.toHaveBeenCalled();
  });

  it('ignores a goal that is not this month (a backfilled past month)', async () => {
    world({ start_date: '2026-11-01', end_date: '2026-11-30' });
    await log();
    expect(mockDeliver).not.toHaveBeenCalled();
  });

  it('ignores a goal that is not active or not found', async () => {
    world(null);
    await log();
    expect(mockDeliver).not.toHaveBeenCalled();
    mockFacts.mockResolvedValue([]); // archived between the two reads
    world();
    await log();
    expect(mockDeliver).not.toHaveBeenCalled();
  });

  it('uses the share of the month for a daily goal (percentage of target x days)', async () => {
    // 5 a day over 31 days = 155; 70 -> 80 of 155 is 45% -> 52%
    world({ frequency_type: 'daily', target_value: '5', before_value: '70', after_value: '80' });
    mockFacts.mockResolvedValue([facts({ frequencyType: 'daily', target: 5, done: 80, percentage: 52 })]);
    await log(10);
    expect(mockDeliver.mock.calls[0][1].dedupeKey).toBe(`milestone:${GOAL}:50`);
  });

  it('works for a measurement goal moving toward its target', async () => {
    // Start 80 kg, target 70: a reading of 74 is 60% of the way; before it, 78 was 20%
    world({ goal_type: 'measurement', start_value: '80', target_value: '70', before_value: '78', after_value: '74' });
    mockFacts.mockResolvedValue([facts({ goalType: 'measurement', unit: 'kg', target: 70, done: 74, percentage: 60, daysLeft: 20 })]);
    await log(74);
    expect(mockDeliver.mock.calls[0][1]).toMatchObject({ kind: 'milestone', dedupeKey: `milestone:${GOAL}:50` });
  });

  it('treats a measurement goal with no earlier reading as sitting at its start', async () => {
    world({ goal_type: 'measurement', start_value: '80', target_value: '70', before_value: null, after_value: '74' });
    mockFacts.mockResolvedValue([facts({ goalType: 'measurement', unit: 'kg', target: 70, done: 74, percentage: 60 })]);
    await log(74);
    expect(mockDeliver).toHaveBeenCalledTimes(1);
  });

  it("stamps sentFor with the member's own date (Asia/Kolkata is already Dec 7)", async () => {
    world({ timezone: 'Asia/Kolkata' });
    await log();
    expect(mockDeliver.mock.calls[0][1].sentFor).toBe('2026-12-07');
  });

  it('falls back to the group zone for an unknown member zone', async () => {
    world({ timezone: 'Not/AZone' });
    await log();
    expect(mockDeliver.mock.calls[0][1].sentFor).toBe('2026-12-06');
  });

  it('lets a delivery failure reach the caller (the route logs it)', async () => {
    world();
    mockDeliver.mockRejectedValueOnce(new Error('push down'));
    await expect(log()).rejects.toThrow('push down');
  });
});
