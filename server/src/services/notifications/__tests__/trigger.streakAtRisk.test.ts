const mockQuery = jest.fn();
jest.mock('../../../db/pool', () => ({ pool: { query: (...args: unknown[]) => mockQuery(...args) } }));
jest.mock('../../../config', () => ({ config: { timezone: 'America/New_York' } }));
jest.mock('../facts', () => ({
  ...jest.requireActual('../facts'),
  loggedToday: jest.fn(),
  streakFacts: jest.fn(),
}));

import { appHour, appToday } from '../../appClock';
import { loggedToday, streakFacts } from '../facts';
import { resetCloseoutSettingsCache, streakAtRisk } from '../triggers/streakAtRisk';
import type { PlannerUser } from '../types';

const mockLoggedToday = loggedToday as jest.Mock;
const mockStreak = streakFacts as jest.Mock;

function member(now: Date, timezone: string, over: Partial<PlannerUser> = {}): PlannerUser {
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
    ...over,
  };
}

const NY = 'America/New_York';
const KOLKATA = 'Asia/Kolkata';
// 02:00Z on the 18th: 21:00 on the 17th in New York
const NY_21 = new Date('2026-12-18T02:00:00Z');
// 15:45Z: 21:15 in Kolkata (the :30 zone), still 10:45 in New York
const KOLKATA_21 = new Date('2026-12-17T15:45:00Z');

const group = (enabled: boolean, hour = 21) => ({ rows: [{ closeout_reminder_enabled: enabled, closeout_hour: hour }] });

beforeEach(() => {
  resetCloseoutSettingsCache();
  mockQuery.mockReset();
  mockQuery.mockResolvedValue(group(true));
  mockLoggedToday.mockReset();
  mockLoggedToday.mockResolvedValue(false);
  mockStreak.mockReset();
  mockStreak.mockResolvedValue({ streak: 14 });
});

describe('streakAtRisk.build', () => {
  it('has the name the planner and logs use', () => {
    expect(streakAtRisk.name).toBe('streak_at_risk');
  });

  it('sends one push at the group close-out hour, keyed by the member\'s local date', async () => {
    const user = member(NY_21, NY);
    expect(user.localHour).toBe(21);
    const [msg, ...rest] = await streakAtRisk.build(user, NY_21);
    expect(rest).toEqual([]);
    expect(msg).toMatchObject({
      kind: 'streak_at_risk',
      channel: 'push',
      dedupeKey: 'streak_at_risk:2026-12-17',
      sentFor: '2026-12-17',
    });
    expect(msg.title).toContain('14-day');
    expect(mockQuery.mock.calls[0][0]).toContain('closeout_reminder_enabled');
    expect(mockQuery.mock.calls[0][1]).toEqual(['g1']);
    expect(mockStreak).toHaveBeenCalledWith('u1', '2026-12-17');
    expect(mockLoggedToday).toHaveBeenCalledWith('u1', '2026-12-17', NY);
  });

  it('reads the close-out hour on the member\'s own clock, including a :30 zone', async () => {
    const user = member(KOLKATA_21, KOLKATA);
    expect(user.localHour).toBe(21);
    expect(await streakAtRisk.build(user, KOLKATA_21)).toHaveLength(1);
    // The same instant is 10:45 in New York: not their hour
    expect(await streakAtRisk.build(member(KOLKATA_21, NY), KOLKATA_21)).toEqual([]);
  });

  it('follows a group\'s own closeout_hour', async () => {
    mockQuery.mockResolvedValue(group(true, 19));
    expect(await streakAtRisk.build(member(NY_21, NY), NY_21)).toEqual([]); // 21 is not 19
    const seven = new Date('2026-12-18T00:00:00Z'); // 19:00 in New York
    expect(await streakAtRisk.build(member(seven, NY), seven)).toHaveLength(1);
  });

  it('sends nothing when the group switched the reminder off', async () => {
    mockQuery.mockResolvedValue(group(false));
    expect(await streakAtRisk.build(member(NY_21, NY), NY_21)).toEqual([]);
    expect(mockLoggedToday).not.toHaveBeenCalled();
  });

  it('sends nothing when the member already logged today', async () => {
    mockLoggedToday.mockResolvedValue(true);
    expect(await streakAtRisk.build(member(NY_21, NY), NY_21)).toEqual([]);
  });

  it('sends nothing for a streak under 3, and sends at exactly 3', async () => {
    mockStreak.mockResolvedValue({ streak: 2 });
    expect(await streakAtRisk.build(member(NY_21, NY), NY_21)).toEqual([]);
    mockStreak.mockResolvedValue({ streak: 3 });
    expect(await streakAtRisk.build(member(NY_21, NY), NY_21)).toHaveLength(1);
  });

  it('sends nothing for a group that no longer exists', async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    expect(await streakAtRisk.build(member(NY_21, NY), NY_21)).toEqual([]);
  });

  it('loads the group once for the members of one planner run', async () => {
    await streakAtRisk.build(member(NY_21, NY), NY_21);
    await streakAtRisk.build(member(NY_21, NY, { id: 'u2' }), new Date(NY_21.getTime() + 30_000));
    expect(mockQuery).toHaveBeenCalledTimes(1);
    // Past the window it asks again, so an admin's change takes effect within minutes
    await streakAtRisk.build(member(NY_21, NY), new Date(NY_21.getTime() + 6 * 60_000 + 60_000));
    expect(mockQuery).toHaveBeenCalledTimes(2);
  });
});

describe('streakAtRisk.due', () => {
  it('is due while the group is unknown, so build can load it', () => {
    expect(streakAtRisk.due(member(NY_21, NY), NY_21)).toBe(true);
  });

  it('once the group is known, is only due at its hour and when its switch is on', async () => {
    await streakAtRisk.build(member(NY_21, NY), NY_21);
    expect(streakAtRisk.due(member(NY_21, NY), NY_21)).toBe(true);
    const soon = new Date(NY_21.getTime() + 60_000);
    // Same group, but a member whose own clock reads 12:00 (say, in another zone) is not at the hour
    expect(streakAtRisk.due(member(NY_21, NY, { localHour: 12 }), soon)).toBe(false);
    // A member in Kolkata at 21:15 on their own clock is at the group's hour on theirs
    expect(streakAtRisk.due(member(KOLKATA_21, KOLKATA), soon)).toBe(true);
  });

  it('once the group is known to have it off, is never due', async () => {
    mockQuery.mockResolvedValue(group(false));
    await streakAtRisk.build(member(NY_21, NY), NY_21);
    expect(streakAtRisk.due(member(NY_21, NY), NY_21)).toBe(false);
  });

  it('is never due for a member with reminders off or paused', () => {
    expect(streakAtRisk.due(member(NY_21, NY, { pushRemindersEnabled: false }), NY_21)).toBe(false);
    expect(streakAtRisk.due(member(NY_21, NY, { remindersPausedAt: new Date('2026-12-10T00:00:00Z') }), NY_21)).toBe(false);
  });
});
