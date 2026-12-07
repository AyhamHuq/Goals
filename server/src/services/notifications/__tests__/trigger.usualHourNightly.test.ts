const mockQuery = jest.fn();
jest.mock('../../../db/pool', () => ({ pool: { query: (...args: unknown[]) => mockQuery(...args) } }));
jest.mock('../../../config', () => ({ config: { timezone: 'America/New_York' } }));

import { appHour, appToday } from '../../appClock';
import { usualHourNightly, usualLogHourFor } from '../triggers/usualHourNightly';
import type { PlannerUser } from '../types';

function member(now: Date, timezone: string): PlannerUser {
  return {
    id: 'u1',
    groupId: 'g1',
    displayName: 'Omar',
    timezone,
    localDate: appToday(now, timezone),
    localHour: appHour(now, timezone),
    smartTiming: true,
    usualLogHour: null,
    reminderHour: 20,
    pushRemindersEnabled: true,
    remindersPausedAt: null,
    createdAt: new Date('2026-11-01T00:00:00Z'),
  };
}

const hours = (...pairs: [number, number][]) => ({ rows: pairs.map(([hr, n]) => ({ hr, n })) });

beforeEach(() => {
  mockQuery.mockReset();
  mockQuery.mockResolvedValue({ rows: [] });
});

describe('usualHourNightly.due', () => {
  it('has the name the planner and logs use', () => {
    expect(usualHourNightly.name).toBe('usual_hour_nightly');
  });

  it('is due all through 03:00 on the member\'s own clock, in a whole-hour zone', () => {
    // 08:00Z-08:45Z is 03:00-03:45 in New York
    for (const iso of ['2026-12-17T08:00:00Z', '2026-12-17T08:15:00Z', '2026-12-17T08:30:00Z', '2026-12-17T08:45:00Z']) {
      const now = new Date(iso);
      expect(usualHourNightly.due(member(now, 'America/New_York'), now)).toBe(true);
    }
    const before = new Date('2026-12-17T07:45:00Z');
    const after = new Date('2026-12-17T09:00:00Z');
    expect(usualHourNightly.due(member(before, 'America/New_York'), before)).toBe(false);
    expect(usualHourNightly.due(member(after, 'America/New_York'), after)).toBe(false);
  });

  it('is due at 03:00 in a :30 zone, at a different instant', () => {
    // Kolkata is UTC+5:30: 21:30Z-22:15Z is 03:00-03:45 there
    const start = new Date('2026-12-17T21:30:00Z');
    const end = new Date('2026-12-17T22:15:00Z');
    const past = new Date('2026-12-17T22:30:00Z');
    const early = new Date('2026-12-17T21:15:00Z');
    expect(usualHourNightly.due(member(start, 'Asia/Kolkata'), start)).toBe(true);
    expect(usualHourNightly.due(member(end, 'Asia/Kolkata'), end)).toBe(true);
    expect(usualHourNightly.due(member(past, 'Asia/Kolkata'), past)).toBe(false);
    expect(usualHourNightly.due(member(early, 'Asia/Kolkata'), early)).toBe(false);
    // And the same instant is not 03:00 in New York
    expect(usualHourNightly.due(member(start, 'America/New_York'), start)).toBe(false);
  });
});

describe('usualHourNightly.build', () => {
  const NOW = new Date('2026-12-17T21:30:00Z');

  it('writes the learned hour and sends nothing', async () => {
    mockQuery.mockResolvedValueOnce(hours([18, 4], [9, 2])).mockResolvedValueOnce({ rows: [] });
    expect(await usualHourNightly.build(member(NOW, 'Asia/Kolkata'), NOW)).toEqual([]);

    const [selectSql, selectParams] = mockQuery.mock.calls[0];
    expect(selectSql).toContain('AT TIME ZONE');
    expect(selectParams.slice(0, 3)).toEqual(['u1', 'Asia/Kolkata', 'America/New_York']);
    expect(selectParams[3]).toEqual(NOW);
    expect(selectParams[4]).toBe(28);

    const [updateSql, updateParams] = mockQuery.mock.calls[1];
    expect(updateSql).toContain('UPDATE users SET usual_log_hour');
    expect(updateParams).toEqual([18, 'u1']);
  });

  it('clears the hour back to NULL when there are fewer than 5 entries', async () => {
    mockQuery.mockResolvedValueOnce(hours([18, 3], [9, 1])).mockResolvedValueOnce({ rows: [] });
    await usualHourNightly.build(member(NOW, 'Asia/Kolkata'), NOW);
    expect(mockQuery.mock.calls[1][1]).toEqual([null, 'u1']);
  });

  it('only writes when the value changed, so the four runs in the hour are harmless', async () => {
    mockQuery.mockResolvedValue(hours([18, 5]));
    await usualHourNightly.build(member(NOW, 'Asia/Kolkata'), NOW);
    expect(mockQuery.mock.calls[1][0]).toContain('IS DISTINCT FROM');
  });
});

describe('usualLogHourFor', () => {
  const NOW = new Date('2026-12-17T21:30:00Z');

  it('takes the most common hour, with a tie going to the earlier hour', async () => {
    mockQuery.mockResolvedValueOnce(hours([20, 3], [7, 3], [12, 1]));
    await expect(usualLogHourFor('u1', 'America/New_York', NOW)).resolves.toBe(7);
  });

  it('needs at least 5 entries in the window', async () => {
    mockQuery.mockResolvedValueOnce(hours([20, 2], [7, 2]));
    await expect(usualLogHourFor('u1', 'America/New_York', NOW)).resolves.toBeNull();
    mockQuery.mockResolvedValueOnce(hours([20, 3], [7, 2]));
    await expect(usualLogHourFor('u1', 'America/New_York', NOW)).resolves.toBe(20);
  });

  it('is null with no entries at all', async () => {
    await expect(usualLogHourFor('u1', 'America/New_York', NOW)).resolves.toBeNull();
  });
});
