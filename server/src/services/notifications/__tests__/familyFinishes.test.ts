jest.mock('../../../db/pool', () => ({ pool: { query: jest.fn() } }));
jest.mock('../../../config', () => ({ config: { timezone: 'America/New_York' } }));
jest.mock('../facts', () => ({
  ...jest.requireActual('../facts'),
  familyFinishes: jest.fn(),
  goalFacts: jest.fn(),
}));

import { pool } from '../../../db/pool';
import { familyFinishes as finishers, goalFacts } from '../facts';
import { appHour, appToday } from '../../appClock';
import { familyFinishes } from '../triggers/familyFinishes';
import type { GoalFacts, PlannerUser } from '../types';

const mockQuery = pool.query as jest.Mock;
const mockFinishers = finishers as jest.Mock;
const mockGoalFacts = goalFacts as jest.Mock;

/** The planner's view of a member at `now`, on their own clock. */
function userAt(now: Date, timezone: string, id = 'u1'): PlannerUser {
  return {
    id,
    groupId: 'grp-1',
    displayName: 'Maryam',
    timezone,
    localDate: appToday(now, timezone),
    localHour: appHour(now, timezone),
    smartTiming: true,
    usualLogHour: null,
    reminderHour: 20,
    pushRemindersEnabled: true,
    remindersPausedAt: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
  };
}

// 19:00 in New York (the group's zone) on 2026-12-06
const NY_EVENING = new Date('2026-12-07T00:00:00Z');
// 19:00 in Kolkata on 2026-12-06 is 13:30 UTC: 08:30 in New York
const KOLKATA_EVENING = new Date('2026-12-06T13:30:00Z');

const reading = (over: Partial<GoalFacts> = {}): GoalFacts => ({
  goalId: 'g1',
  title: 'Read 300 pages',
  categoryName: 'Reading',
  unit: 'pages',
  frequencyType: 'total',
  goalType: 'accumulation',
  target: 300,
  done: 100,
  percentage: 33,
  paceDelta: -20,
  neededToday: 12,
  daysLeft: 24,
  requiredPerDay: 8,
  paceGapPct: 6,
  ...over,
});

function groupShares(on: boolean | null) {
  mockQuery.mockImplementation(async (sql: string) => {
    if (/FROM groups/.test(sql)) return { rows: on === null ? [] : [{ share_finishes_enabled: on }] };
    return { rows: [] };
  });
}

const layla = { userId: 'u2', displayName: 'Layla', goalTitles: ['Run 30 miles'] };

beforeEach(() => {
  mockQuery.mockReset();
  mockFinishers.mockReset();
  mockGoalFacts.mockReset();
  mockFinishers.mockResolvedValue([]);
  mockGoalFacts.mockResolvedValue([]);
});

describe('familyFinishes trigger', () => {
  it('keeps its name', () => {
    expect(familyFinishes.name).toBe('family_finishes');
  });

  describe('due', () => {
    it('is due only in the 19:00 hour on the member own clock', () => {
      const due = (iso: string, tz = 'America/New_York') => {
        const now = new Date(iso);
        return familyFinishes.due(userAt(now, tz), now);
      };
      expect(due('2026-12-06T23:45:00Z')).toBe(false); // 18:45 in New York
      expect(due('2026-12-07T00:00:00Z')).toBe(true); // 19:00
      expect(due('2026-12-07T00:45:00Z')).toBe(true); // 19:45
      expect(due('2026-12-07T01:00:00Z')).toBe(false); // 20:00
    });

    it('follows a member in another zone, including a half-hour offset (Asia/Kolkata)', () => {
      const due = (iso: string, tz: string) => {
        const now = new Date(iso);
        return familyFinishes.due(userAt(now, tz), now);
      };
      // At 13:30 UTC it is 19:00 in Kolkata but 08:30 in New York
      expect(due('2026-12-06T13:30:00Z', 'Asia/Kolkata')).toBe(true);
      expect(due('2026-12-06T13:30:00Z', 'America/New_York')).toBe(false);
      expect(due('2026-12-06T14:15:00Z', 'Asia/Kolkata')).toBe(true); // 19:45
      expect(due('2026-12-06T14:30:00Z', 'Asia/Kolkata')).toBe(false); // 20:00
      expect(due('2026-12-06T13:00:00Z', 'Asia/Kolkata')).toBe(false); // 18:30
    });
  });

  describe('build', () => {
    it('sends one push naming who finished, never the recipient', async () => {
      groupShares(true);
      mockFinishers.mockResolvedValue([layla, { userId: 'u3', displayName: 'Adam', goalTitles: ['Read'] }]);
      const [msg, ...rest] = await familyFinishes.build(userAt(NY_EVENING, 'America/New_York'), NY_EVENING);
      expect(rest).toEqual([]);
      expect(mockFinishers).toHaveBeenCalledWith('grp-1', '2026-12-06', 'u1');
      expect(msg).toMatchObject({
        kind: 'family_finishes',
        channel: 'push',
        dedupeKey: 'family_finishes:2026-12-06',
        sentFor: '2026-12-06',
        title: 'Layla and Adam finished today',
        url: '/',
      });
    });

    it('names the recipient own goal that is up next, when one is behind', async () => {
      groupShares(true);
      mockFinishers.mockResolvedValue([layla]);
      mockGoalFacts.mockResolvedValue([reading()]);
      const [msg] = await familyFinishes.build(userAt(NY_EVENING, 'America/New_York'), NY_EVENING);
      expect(msg.body).toBe("Your Reading goal is up next, whenever you're ready.");
      expect(mockGoalFacts).toHaveBeenCalledWith('u1', '2026-12-06', { memberDay: '2026-12-06' });
    });

    it('keeps the body about the family day when the member has nothing behind', async () => {
      groupShares(true);
      mockFinishers.mockResolvedValue([layla]);
      mockGoalFacts.mockResolvedValue([reading({ neededToday: 0, percentage: 100 })]);
      const [msg] = await familyFinishes.build(userAt(NY_EVENING, 'America/New_York'), NY_EVENING);
      expect(msg.body).toBe('A good day for the family.');
    });

    it('sends nothing when nobody finished', async () => {
      groupShares(true);
      await expect(familyFinishes.build(userAt(NY_EVENING, 'America/New_York'), NY_EVENING)).resolves.toEqual([]);
    });

    it('sends nothing, and reads no facts, when the group switch is off', async () => {
      groupShares(false);
      mockFinishers.mockResolvedValue([layla]);
      await expect(familyFinishes.build(userAt(NY_EVENING, 'America/New_York'), NY_EVENING)).resolves.toEqual([]);
      expect(mockFinishers).not.toHaveBeenCalled();
      expect(mockQuery.mock.calls[0][1]).toEqual(['grp-1']);
    });

    it('sends nothing for a member whose group is gone', async () => {
      groupShares(null);
      await expect(familyFinishes.build(userAt(NY_EVENING, 'America/New_York'), NY_EVENING)).resolves.toEqual([]);
    });

    it('keys the day on the recipient own date and looks at the group date', async () => {
      groupShares(true);
      mockFinishers.mockResolvedValue([layla]);
      const [msg] = await familyFinishes.build(userAt(KOLKATA_EVENING, 'Asia/Kolkata'), KOLKATA_EVENING);
      expect(msg.dedupeKey).toBe('family_finishes:2026-12-06');
      expect(msg.sentFor).toBe('2026-12-06');
      expect(mockFinishers).toHaveBeenCalledWith('grp-1', appToday(KOLKATA_EVENING), 'u1');
    });

    it("uses the member's date for the key when it differs from the group's (Pacific/Auckland)", async () => {
      groupShares(true);
      mockFinishers.mockResolvedValue([layla]);
      // 20:00 UTC on Dec 6 is already Dec 7 (09:00) in Auckland but 15:00 on Dec 6 in New York;
      // the member's local hour is forced to 19 to stand in for a due run
      const now = new Date('2026-12-06T20:00:00Z');
      const user = { ...userAt(now, 'Pacific/Auckland'), localHour: 19 };
      const [msg] = await familyFinishes.build(user, now);
      expect(msg.dedupeKey).toBe('family_finishes:2026-12-07');
      expect(mockFinishers).toHaveBeenCalledWith('grp-1', '2026-12-06', 'u1');
    });

    it('never says who has not finished', async () => {
      groupShares(true);
      mockFinishers.mockResolvedValue([layla]);
      const [msg] = await familyFinishes.build(userAt(NY_EVENING, 'America/New_York'), NY_EVENING);
      expect(`${msg.title} ${msg.body}`).not.toMatch(/haven't|hasn't|not yet|only|behind/i);
    });
  });
});
