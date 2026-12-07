jest.mock('../../../config', () => ({ config: { timezone: 'America/New_York' } }));
jest.mock('../../../db/pool', () => ({ pool: { query: jest.fn() } }));
jest.mock('../facts', () => ({
  ...jest.requireActual('../facts'),
  goalFacts: jest.fn(),
  streakFacts: jest.fn(),
  familyFinishes: jest.fn(),
}));
jest.mock('../emails', () => ({
  recapEmail: jest.fn().mockReturnValue({ subject: 'Your week: 4 of 7 days logged', html: '<p>hi</p>', text: 'hi' }),
}));
jest.mock('../triggers/recapQueries', () => ({
  recapSettings: jest.fn(),
  recapAlreadySent: jest.fn(),
  loggedDays: jest.fn(),
  cheerNames: jest.fn(),
}));

import { appHour, appToday } from '../../appClock';
import { recapEmail } from '../emails';
import { familyFinishes, goalFacts, streakFacts } from '../facts';
import { cheerNames, loggedDays, recapAlreadySent, recapSettings } from '../triggers/recapQueries';
import { bestDayOf, weekLabel, weeklyRecap } from '../triggers/weeklyRecap';
import type { GoalFacts, PlannerUser } from '../types';

const mockSettings = recapSettings as jest.Mock;
const mockSent = recapAlreadySent as jest.Mock;
const mockDays = loggedDays as jest.Mock;
const mockCheers = cheerNames as jest.Mock;
const mockGoals = goalFacts as jest.Mock;
const mockStreak = streakFacts as jest.Mock;
const mockFinishes = familyFinishes as jest.Mock;
const mockEmail = recapEmail as jest.Mock;

function userAt(now: Date, timezone: string, over: Partial<PlannerUser> = {}): PlannerUser {
  return {
    id: 'u1',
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
    ...over,
  };
}

// Sunday 2026-12-06 at 18:00 in New York
const NY_SUNDAY = new Date('2026-12-06T23:00:00Z');
// Sunday 2026-12-06 at 18:00 in Kolkata is 12:30 UTC (07:30 in New York)
const KOLKATA_SUNDAY = new Date('2026-12-06T12:30:00Z');

const reading: GoalFacts = {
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
};

const day = (d: string, entries: number) => ({ day: d, entries });

beforeEach(() => {
  jest.clearAllMocks();
  mockSettings.mockResolvedValue({ groupName: 'The Huqs', weeklyRecapEnabled: true, emailOn: true });
  mockSent.mockResolvedValue(false);
  mockDays.mockResolvedValue([day('2026-12-01', 1), day('2026-12-03', 3), day('2026-12-04', 1), day('2026-12-06', 2)]);
  mockCheers.mockResolvedValue([]);
  mockGoals.mockResolvedValue([reading]);
  mockStreak.mockResolvedValue({ streak: 4 });
  mockFinishes.mockResolvedValue([]);
});

describe('weekLabel', () => {
  it('abbreviates the month once when the week stays inside it', () => {
    expect(weekLabel('2026-11-09', '2026-11-15')).toBe('Nov 9 – 15');
    expect(weekLabel('2026-12-01', '2026-12-06')).toBe('Dec 1 – 6');
  });

  it('names both months when the week crosses a month or year', () => {
    expect(weekLabel('2026-11-30', '2026-12-06')).toBe('Nov 30 – Dec 6');
    expect(weekLabel('2026-12-28', '2027-01-03')).toBe('Dec 28 – Jan 3');
  });
});

describe('bestDayOf', () => {
  it('picks the day with the most logs, with a sentence about it', () => {
    expect(bestDayOf([day('2026-12-01', 1), day('2026-12-03', 3), day('2026-12-04', 1)])).toEqual({
      day: 'Thursday',
      note: '3 logs, your busiest day of the week.',
    });
  });

  it('names no best day when there is no standout', () => {
    expect(bestDayOf([])).toBeUndefined();
    expect(bestDayOf([day('2026-12-01', 1), day('2026-12-03', 1)])).toBeUndefined(); // one log each
    expect(bestDayOf([day('2026-12-01', 3), day('2026-12-03', 3)])).toBeUndefined(); // a tie
    expect(bestDayOf([day('2026-12-01', 0), day('2026-12-02', 0)])).toBeUndefined(); // close-outs only
  });
});

describe('weeklyRecap trigger', () => {
  it('keeps its name', () => {
    expect(weeklyRecap.name).toBe('weekly_recap');
  });

  describe('due', () => {
    const due = (iso: string, tz: string) => {
      const now = new Date(iso);
      return weeklyRecap.due(userAt(now, tz), now);
    };

    it('is due on a Sunday in the 18:00 hour of the member own clock', () => {
      expect(due('2026-12-06T23:00:00Z', 'America/New_York')).toBe(true);
      expect(due('2026-12-06T23:45:00Z', 'America/New_York')).toBe(true);
      expect(due('2026-12-06T22:45:00Z', 'America/New_York')).toBe(false); // 17:45
      expect(due('2026-12-07T00:00:00Z', 'America/New_York')).toBe(false); // 19:00
    });

    it('is not due on other days at 18:00', () => {
      expect(due('2026-12-05T23:00:00Z', 'America/New_York')).toBe(false); // Saturday
      expect(due('2026-12-07T23:00:00Z', 'America/New_York')).toBe(false); // Monday
    });

    it('follows the member zone, including a half-hour offset (Asia/Kolkata)', () => {
      // 12:30 UTC Sunday: 18:00 in Kolkata, 07:30 in New York
      expect(due('2026-12-06T12:30:00Z', 'Asia/Kolkata')).toBe(true);
      expect(due('2026-12-06T12:30:00Z', 'America/New_York')).toBe(false);
      // 19:00 UTC Saturday is 00:30 Sunday in Kolkata: Sunday, but not 18:00
      expect(due('2026-12-05T19:00:00Z', 'Asia/Kolkata')).toBe(false);
      // 18:00 Saturday in Kolkata is not Sunday
      expect(due('2026-12-05T12:30:00Z', 'Asia/Kolkata')).toBe(false);
    });
  });

  describe('build', () => {
    it('builds the recap email from the week, the streak, the goals and the group name', async () => {
      const user = userAt(NY_SUNDAY, 'America/New_York');
      const [msg, ...rest] = await weeklyRecap.build(user, NY_SUNDAY);
      expect(rest).toEqual([]);

      // Monday to Sunday ending the member's Sunday
      expect(mockDays).toHaveBeenCalledWith('u1', '2026-11-30', '2026-12-06');
      expect(mockGoals).toHaveBeenCalledWith('u1', '2026-12-06');
      expect(mockStreak).toHaveBeenCalledWith('u1', '2026-12-06');
      expect(mockEmail).toHaveBeenCalledWith({
        userId: 'u1',
        name: 'Maryam',
        weekLabel: 'Nov 30 – Dec 6',
        daysLogged: 4,
        streak: 4,
        goals: [reading],
        bestDay: { day: 'Thursday', note: '3 logs, your busiest day of the week.' },
        family: [],
        groupName: 'The Huqs',
      });
      expect(msg).toEqual({
        kind: 'weekly_recap',
        channel: 'email',
        dedupeKey: 'weekly_recap:2026-12-06',
        sentFor: '2026-12-06',
        title: 'Your week: 4 of 7 days logged',
        body: '4 of 7 days logged',
        url: '/',
        email: { subject: 'Your week: 4 of 7 days logged', html: '<p>hi</p>', text: 'hi' },
      });
    });

    it('keys the recap on the member own Sunday (Asia/Kolkata)', async () => {
      const [msg] = await weeklyRecap.build(userAt(KOLKATA_SUNDAY, 'Asia/Kolkata'), KOLKATA_SUNDAY);
      expect(msg.dedupeKey).toBe('weekly_recap:2026-12-06');
      expect(mockDays).toHaveBeenCalledWith('u1', '2026-11-30', '2026-12-06');
    });

    it('adds sentences about who finished and who cheered, in plain positive words', async () => {
      mockFinishes.mockImplementation(async (_group: string, date: string) =>
        date === '2026-12-02'
          ? [{ userId: 'u2', displayName: 'Layla', goalTitles: ['Run'] }]
          : date === '2026-12-05'
            ? [
                { userId: 'u2', displayName: 'Layla', goalTitles: ['Read'] },
                { userId: 'u3', displayName: 'Adam', goalTitles: ['Run'] },
              ]
            : [],
      );
      mockCheers.mockResolvedValue(['Sam', 'Adam']);
      await weeklyRecap.build(userAt(NY_SUNDAY, 'America/New_York'), NY_SUNDAY);
      const { family } = mockEmail.mock.calls[0][0];
      expect(family).toEqual(['Layla and Adam finished a goal this week.', 'Sam and Adam cheered you on this week.']);
      expect(mockFinishes).toHaveBeenCalledTimes(7);
      expect(mockFinishes).toHaveBeenCalledWith('grp-1', '2026-11-30', 'u1');
      expect(mockFinishes).toHaveBeenCalledWith('grp-1', '2026-12-06', 'u1');
      expect(family.join(' ')).not.toMatch(/haven't|hasn't|not yet|no one|nobody/i);
    });

    it('leaves family out when nothing happened rather than saying so', async () => {
      await weeklyRecap.build(userAt(NY_SUNDAY, 'America/New_York'), NY_SUNDAY);
      expect(mockEmail.mock.calls[0][0].family).toEqual([]);
    });

    it('omits bestDay when there is no standout day', async () => {
      mockDays.mockResolvedValue([day('2026-12-01', 1), day('2026-12-02', 1)]);
      await weeklyRecap.build(userAt(NY_SUNDAY, 'America/New_York'), NY_SUNDAY);
      expect(mockEmail.mock.calls[0][0]).not.toHaveProperty('bestDay');
    });

    it('counts a closed-out day as a day logged', async () => {
      mockDays.mockResolvedValue([day('2026-12-01', 0), day('2026-12-02', 2)]);
      await weeklyRecap.build(userAt(NY_SUNDAY, 'America/New_York'), NY_SUNDAY);
      expect(mockEmail.mock.calls[0][0].daysLogged).toBe(2);
    });

    it.each([
      ['the group switch is off', () => mockSettings.mockResolvedValue({ groupName: 'g', weeklyRecapEnabled: false, emailOn: true })],
      ['the member turned recap email off', () => mockSettings.mockResolvedValue({ groupName: 'g', weeklyRecapEnabled: true, emailOn: false })],
      ['the member is gone', () => mockSettings.mockResolvedValue(null)],
      ['this Sunday was already sent', () => mockSent.mockResolvedValue(true)],
      ['they did not log all week', () => mockDays.mockResolvedValue([])],
    ])('sends nothing when %s', async (_label, arrange) => {
      arrange();
      await expect(weeklyRecap.build(userAt(NY_SUNDAY, 'America/New_York'), NY_SUNDAY)).resolves.toEqual([]);
      expect(mockEmail).not.toHaveBeenCalled();
    });

    it('sends nothing, and reads nothing, for a member whose reminders the lapse journey paused', async () => {
      const user = userAt(NY_SUNDAY, 'America/New_York', { remindersPausedAt: new Date('2026-11-20T00:00:00Z') });
      await expect(weeklyRecap.build(user, NY_SUNDAY)).resolves.toEqual([]);
      expect(mockSettings).not.toHaveBeenCalled();
    });

    it('does the heavy reading only after the cheap checks pass', async () => {
      mockSent.mockResolvedValue(true);
      await weeklyRecap.build(userAt(NY_SUNDAY, 'America/New_York'), NY_SUNDAY);
      expect(mockDays).not.toHaveBeenCalled();
      expect(mockFinishes).not.toHaveBeenCalled();
      expect(mockGoals).not.toHaveBeenCalled();
    });
  });
});
