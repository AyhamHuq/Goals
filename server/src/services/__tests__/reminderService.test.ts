import { CLOSEOUT_HOUR, runHourly, sendCloseoutReminders, sendDailyReminders } from '../reminderService';

jest.mock('../../db/pool', () => ({ pool: { query: jest.fn() } }));
jest.mock('../../config', () => ({ config: { timezone: 'America/New_York' } }));
jest.mock('../pushService', () => ({ sendPushNotification: jest.fn().mockResolvedValue({ sent: 1, failed: 0 }) }));
jest.mock('../streakService', () => ({ getUserStreak: jest.fn().mockResolvedValue(0) }));
jest.mock('../challengeService', () => ({ transitionExpiredChallenges: jest.fn().mockResolvedValue(undefined) }));

import { pool } from '../../db/pool';
import { sendPushNotification } from '../pushService';
import { getUserStreak } from '../streakService';
import { transitionExpiredChallenges } from '../challengeService';

const mockQuery = pool.query as jest.Mock;
const mockPush = sendPushNotification as jest.Mock;
const mockStreak = getUserStreak as jest.Mock;
const mockTransition = transitionExpiredChallenges as jest.Mock;

const users = (...names: string[]) => ({ rows: names.map((n) => ({ id: `id-${n}`, display_name: n })) });
const claimed = { rows: [{ id: 'log-1' }] };
const notClaimed = { rows: [] };

beforeEach(() => {
  mockQuery.mockReset();
  mockPush.mockClear();
  mockStreak.mockReset();
  mockStreak.mockResolvedValue(0);
  mockTransition.mockClear();
});

describe('sendDailyReminders', () => {
  it('selects members whose own reminder hour it is', async () => {
    mockQuery.mockResolvedValueOnce(users());
    await sendDailyReminders('2026-12-17', 8);
    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toContain('u.reminder_hour = $2');
    expect(sql).toContain('push_subscriptions');
    expect(sql).toContain('daily_completions');
    expect(params).toEqual(['2026-12-17', 8]);
  });

  it('claims the slot, then pushes a streak message', async () => {
    mockQuery.mockResolvedValueOnce(users('Omar')).mockResolvedValueOnce(claimed);
    mockStreak.mockResolvedValue(5);
    await sendDailyReminders('2026-12-17', 20);
    expect(mockQuery.mock.calls[1][1]).toEqual(['id-Omar', 'reminder_daily', 'pace', '2026-12-17', 'reminder_daily:2026-12-17']);
    expect(mockQuery.mock.calls[1][0]).toContain('ON CONFLICT (user_id, dedupe_key)');
    expect(mockPush).toHaveBeenCalledWith('id-Omar', 'Goals', expect.stringContaining('5-day streak'));
  });

  it('does not push when the slot was already taken', async () => {
    mockQuery.mockResolvedValueOnce(users('Omar')).mockResolvedValueOnce(notClaimed);
    await sendDailyReminders('2026-12-17', 20);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('keeps going when one member fails', async () => {
    mockQuery
      .mockResolvedValueOnce(users('Omar', 'Layla'))
      .mockResolvedValueOnce(claimed)
      .mockResolvedValueOnce(claimed);
    mockPush.mockRejectedValueOnce(new Error('push down')).mockResolvedValueOnce({ sent: 1, failed: 0 });
    await sendDailyReminders('2026-12-17', 20);
    expect(mockPush).toHaveBeenCalledTimes(2);
  });
});

describe('sendCloseoutReminders', () => {
  it('only targets groups that turned it on, and skips anyone who logged or just got a reminder', async () => {
    mockQuery.mockResolvedValueOnce(users());
    await sendCloseoutReminders('2026-12-17');
    const sql = mockQuery.mock.calls[0][0] as string;
    expect(sql).toContain('closeout_reminder_enabled');
    expect(sql).toContain('daily_completions');
    expect(sql).toContain('progress_entries');
    expect(sql).toContain("'reminder_daily'");
    expect(sql).toContain("INTERVAL '90 minutes'");
  });

  it('claims the close-out slot then pushes', async () => {
    mockQuery.mockResolvedValueOnce(users('Sara')).mockResolvedValueOnce(claimed);
    await sendCloseoutReminders('2026-12-17');
    expect(mockQuery.mock.calls[1][1]).toEqual(['id-Sara', 'reminder_closeout', 'streak', '2026-12-17', 'reminder_closeout:2026-12-17']);
    expect(mockPush).toHaveBeenCalledWith('id-Sara', 'Goals', expect.stringContaining('day closes soon'));
  });
});

describe('runHourly (group clock is America/New_York)', () => {
  // 13:00Z in December = 8 AM in New York
  it('runs the daily reminders for the current hour only', async () => {
    mockQuery.mockResolvedValue(users());
    await runHourly(new Date('2026-12-17T13:00:00Z'));
    expect(mockQuery).toHaveBeenCalledTimes(1);
    expect(mockQuery.mock.calls[0][1]).toEqual(['2026-12-17', 8]);
    expect(mockTransition).not.toHaveBeenCalled();
  });

  it('adds the close-out nudge at 9 PM', async () => {
    mockQuery.mockResolvedValue(users());
    expect(CLOSEOUT_HOUR).toBe(21);
    await runHourly(new Date('2026-12-18T02:00:00Z')); // 9 PM on Dec 17 in New York
    expect(mockQuery).toHaveBeenCalledTimes(2);
    expect(mockQuery.mock.calls[0][1]).toEqual(['2026-12-17', 21]);
    expect(mockQuery.mock.calls[1][0]).toContain('closeout_reminder_enabled');
  });

  it('closes out ended challenges at midnight', async () => {
    mockQuery.mockResolvedValue(users());
    await runHourly(new Date('2026-12-18T05:00:00Z')); // midnight on Dec 18
    expect(mockTransition).toHaveBeenCalledTimes(1);
  });
});
