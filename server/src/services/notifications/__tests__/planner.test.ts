import type { Message, PlannerUser, Trigger } from '../types';

jest.mock('../../../db/pool', () => ({ pool: { query: jest.fn() } }));
jest.mock('../../../config', () => ({ config: { timezone: 'America/New_York' } }));
jest.mock('../dispatcher', () => ({
  deliver: jest.fn().mockResolvedValue({ outcome: 'sent' }),
  flushQueue: jest.fn().mockResolvedValue({ sent: 0, failed: 0, skipped: 0 }),
}));
// Record what the planner logs (JSON lines) so a test can assert on a failed flush
const mockLogLines: string[] = [];
jest.mock('../../../logger', () => {
  const actual = jest.requireActual('../../../logger');
  return {
    ...actual,
    logger: actual.createLogger({
      level: 'trace',
      destination: { write: (line: string) => mockLogLines.push(line) },
    }),
  };
});
jest.mock('../triggers', () => ({ triggers: [] as Trigger[] }));

import { pool } from '../../../db/pool';
import { deliver, flushQueue } from '../dispatcher';
import { triggers } from '../triggers';
import { runPlanner } from '../planner';

const mockQuery = pool.query as jest.Mock;
const mockDeliver = deliver as jest.Mock;
const mockFlush = flushQueue as jest.Mock;
const registry = triggers as Trigger[];

const row = (over: Record<string, unknown> = {}) => ({
  id: 'u1',
  group_id: 'g1',
  display_name: 'Alice',
  timezone: 'America/New_York',
  smart_timing: true,
  usual_log_hour: null,
  reminder_hour: 20,
  push_reminders_enabled: true,
  reminders_paused_at: null,
  created_at: new Date('2026-01-01T00:00:00Z'),
  ...over,
});

const msg = (key: string): Message => ({
  kind: 'pace_checkin',
  channel: 'push',
  dedupeKey: key,
  sentFor: '2026-12-17',
  title: 't',
  body: 'b',
  url: '/',
});

/** A trigger that is always due and records each member it saw. */
function fakeTrigger(name: string, seen: PlannerUser[] = [], build?: Trigger['build']): Trigger {
  return {
    name,
    due: () => true,
    build:
      build ??
      (async (user) => {
        seen.push(user);
        return [msg(`${name}:${user.id}`)];
      }),
  };
}

beforeEach(() => {
  mockQuery.mockReset();
  mockDeliver.mockClear();
  mockFlush.mockReset().mockResolvedValue({ sent: 0, failed: 0, skipped: 0 });
  mockLogLines.length = 0;
  registry.length = 0;
});

describe('runPlanner', () => {
  it('loads every member with one query', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [row(), row({ id: 'u2' }), row({ id: 'u3' })] });
    await runPlanner(new Date('2026-12-17T12:00:00Z'));
    expect(mockQuery).toHaveBeenCalledTimes(1);
    expect(mockQuery.mock.calls[0][0]).toMatch(/group_id IS NOT NULL/);
  });

  it('does nothing and delivers nothing with no triggers', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [row()] });
    await runPlanner(new Date('2026-12-17T12:00:00Z'));
    expect(mockDeliver).not.toHaveBeenCalled();
  });

  it("works out each member's own local date and hour, including a :30 offset", async () => {
    const seen: PlannerUser[] = [];
    registry.push(fakeTrigger('t', seen));
    mockQuery.mockResolvedValueOnce({
      rows: [
        row({ id: 'ny', timezone: 'America/New_York' }),
        row({ id: 'in', timezone: 'Asia/Kolkata' }),
        row({ id: 'nz', timezone: 'Pacific/Auckland' }),
      ],
    });
    // 2026-12-17 19:30 UTC = 14:30 New York, 01:00 (next day) Kolkata, 08:30 (next day) Auckland
    await runPlanner(new Date('2026-12-17T19:30:00Z'));
    const by = Object.fromEntries(seen.map((u) => [u.id, u]));
    expect(by.ny).toMatchObject({ timezone: 'America/New_York', localDate: '2026-12-17', localHour: 14 });
    expect(by.in).toMatchObject({ timezone: 'Asia/Kolkata', localDate: '2026-12-18', localHour: 1 });
    expect(by.nz).toMatchObject({ timezone: 'Pacific/Auckland', localDate: '2026-12-18', localHour: 8 });
  });

  it('puts a :30 offset member on the right hour either side of the half hour', async () => {
    const seen: PlannerUser[] = [];
    registry.push(fakeTrigger('t', seen));
    mockQuery.mockResolvedValue({ rows: [row({ id: 'in', timezone: 'Asia/Kolkata' })] });
    // 14:30 UTC = 20:00 Kolkata; 14:15 UTC = 19:45 Kolkata
    await runPlanner(new Date('2026-12-17T14:30:00Z'));
    await runPlanner(new Date('2026-12-17T14:15:00Z'));
    expect(seen.map((u) => u.localHour)).toEqual([20, 19]);
  });

  it('falls back to the group clock for a member with no time zone', async () => {
    const seen: PlannerUser[] = [];
    registry.push(fakeTrigger('t', seen));
    mockQuery.mockResolvedValueOnce({ rows: [row({ timezone: null })] });
    await runPlanner(new Date('2026-12-17T03:00:00Z')); // 22:00 on the 16th in New York
    expect(seen[0]).toMatchObject({ timezone: 'America/New_York', localDate: '2026-12-16', localHour: 22 });
  });

  it('maps the member columns onto the PlannerUser', async () => {
    const seen: PlannerUser[] = [];
    registry.push(fakeTrigger('t', seen));
    const created = new Date('2026-03-04T05:06:07Z');
    const paused = new Date('2026-12-01T00:00:00Z');
    mockQuery.mockResolvedValueOnce({
      rows: [
        row({
          smart_timing: false,
          usual_log_hour: 18,
          reminder_hour: 9,
          push_reminders_enabled: false,
          reminders_paused_at: paused,
          created_at: created,
        }),
      ],
    });
    await runPlanner(new Date('2026-12-17T12:00:00Z'));
    expect(seen[0]).toMatchObject({
      id: 'u1',
      groupId: 'g1',
      displayName: 'Alice',
      smartTiming: false,
      usualLogHour: 18,
      reminderHour: 9,
      pushRemindersEnabled: false,
      remindersPausedAt: paused,
      createdAt: created,
    });
  });

  it('only builds triggers whose due() is true and delivers every message', async () => {
    const offBuild = jest.fn();
    registry.push(
      { name: 'off', due: () => false, build: offBuild },
      {
        name: 'two',
        due: () => true,
        build: async () => [msg('a'), msg('b')],
      },
    );
    mockQuery.mockResolvedValueOnce({ rows: [row()] });
    await runPlanner(new Date('2026-12-17T12:00:00Z'));
    expect(offBuild).not.toHaveBeenCalled();
    expect(mockDeliver.mock.calls.map((c) => [c[0], c[1].dedupeKey])).toEqual([
      ['u1', 'a'],
      ['u1', 'b'],
    ]);
  });

  it('passes due() the member and the run time', async () => {
    const due = jest.fn().mockReturnValue(false);
    registry.push({ name: 'x', due, build: jest.fn() });
    mockQuery.mockResolvedValueOnce({ rows: [row()] });
    const now = new Date('2026-12-17T12:00:00Z');
    await runPlanner(now);
    expect(due).toHaveBeenCalledWith(expect.objectContaining({ id: 'u1' }), now);
  });

  it('keeps going when a trigger throws', async () => {
    registry.push(
      fakeTrigger('boom', [], async () => {
        throw new Error('bad trigger');
      }),
      fakeTrigger('ok'),
    );
    mockQuery.mockResolvedValueOnce({ rows: [row(), row({ id: 'u2' })] });
    await expect(runPlanner(new Date('2026-12-17T12:00:00Z'))).resolves.toBeUndefined();
    expect(mockDeliver.mock.calls.map((c) => c[1].dedupeKey)).toEqual(['ok:u1', 'ok:u2']);
  });

  it('keeps going when a trigger throws from due()', async () => {
    registry.push(
      {
        name: 'bad-due',
        due: () => {
          throw new Error('nope');
        },
        build: jest.fn(),
      },
      fakeTrigger('ok'),
    );
    mockQuery.mockResolvedValueOnce({ rows: [row()] });
    await runPlanner(new Date('2026-12-17T12:00:00Z'));
    expect(mockDeliver).toHaveBeenCalledTimes(1);
  });

  it("keeps going when one member's delivery fails", async () => {
    registry.push(fakeTrigger('t'));
    mockDeliver.mockRejectedValueOnce(new Error('push down'));
    mockQuery.mockResolvedValueOnce({ rows: [row(), row({ id: 'u2' })] });
    await runPlanner(new Date('2026-12-17T12:00:00Z'));
    expect(mockDeliver.mock.calls.map((c) => c[0])).toEqual(['u1', 'u2']);
  });

  it('skips a member whose zone is not one the runtime knows, using the group clock', async () => {
    const seen: PlannerUser[] = [];
    registry.push(fakeTrigger('t', seen));
    mockQuery.mockResolvedValueOnce({ rows: [row({ timezone: 'Not/AZone' }), row({ id: 'u2' })] });
    await runPlanner(new Date('2026-12-17T12:00:00Z'));
    expect(seen.map((u) => [u.id, u.timezone])).toEqual([
      ['u1', 'America/New_York'],
      ['u2', 'America/New_York'],
    ]);
  });

  it('propagates a failure to load the members (so the cron run is recorded as failed)', async () => {
    mockQuery.mockRejectedValueOnce(new Error('db down'));
    await expect(runPlanner(new Date())).rejects.toThrow('db down');
  });

  describe('flushing the queue', () => {
    it('flushes held notifications with the run time, after the triggers have delivered', async () => {
      registry.push(fakeTrigger('t'));
      mockQuery.mockResolvedValueOnce({ rows: [row()] });
      const now = new Date('2026-12-17T12:00:00Z');
      await runPlanner(now);
      expect(mockFlush).toHaveBeenCalledTimes(1);
      expect(mockFlush).toHaveBeenCalledWith(now);
      expect(mockDeliver.mock.invocationCallOrder[0]).toBeLessThan(mockFlush.mock.invocationCallOrder[0]);
    });

    it('logs a flush failure under the notifications logger without failing the run', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [row()] });
      mockFlush.mockRejectedValueOnce(new Error('flush down'));
      await expect(runPlanner(new Date('2026-12-17T12:00:00Z'))).resolves.toBeUndefined();
      const logged = mockLogLines.map((line) => JSON.parse(line));
      expect(logged).toContainEqual(
        expect.objectContaining({ level: 'error', module: 'notifications', msg: 'flushing the notification queue failed' }),
      );
    });

    it('still flushes when loading the members fails, and still reports that failure', async () => {
      mockQuery.mockRejectedValueOnce(new Error('db down'));
      const now = new Date('2026-12-17T12:00:00Z');
      await expect(runPlanner(now)).rejects.toThrow('db down');
      expect(mockFlush).toHaveBeenCalledWith(now);
    });

    it('reports the member load failure even when the flush fails too', async () => {
      mockQuery.mockRejectedValueOnce(new Error('db down'));
      mockFlush.mockRejectedValueOnce(new Error('flush down'));
      await expect(runPlanner(new Date())).rejects.toThrow('db down');
    });
  });
});
