const mockQuery = jest.fn();
jest.mock('../../../db/pool', () => ({ pool: { query: (...args: unknown[]) => mockQuery(...args) } }));
// The group's clock, so the dates in these tests don't depend on the machine's TZ
jest.mock('../../../config', () => ({ config: { timezone: 'America/New_York' } }));

const mockLastActive = jest.fn();
jest.mock('../activity', () => ({
  ...jest.requireActual('../activity'),
  lastActiveDate: (...args: unknown[]) => mockLastActive(...args),
}));

const mockGoalFacts = jest.fn();
jest.mock('../facts', () => ({
  ...jest.requireActual('../facts'),
  goalFacts: (...args: unknown[]) => mockGoalFacts(...args),
}));

const mockLapseEmail = jest.fn();
jest.mock('../emails', () => ({ lapseEmail: (...args: unknown[]) => mockLapseEmail(...args) }));

import { lapseJourney } from '../triggers/lapseJourney';
import type { GoalFacts, PlannerUser } from '../types';

// 14:00 UTC on 10 Dec is 09:00 on the group's clock (New York, EST)
const NOW = new Date('2026-12-10T14:00:00Z');

function user(overrides: Partial<PlannerUser> = {}): PlannerUser {
  return {
    id: 'u1',
    groupId: 'g1',
    displayName: 'Sam',
    timezone: 'America/New_York',
    localDate: '2026-12-10',
    localHour: 9,
    smartTiming: false,
    usualLogHour: null,
    reminderHour: 9,
    pushRemindersEnabled: true,
    remindersPausedAt: null,
    createdAt: new Date('2026-09-01T00:00:00Z'),
    ...overrides,
  };
}

function goal(overrides: Partial<GoalFacts> = {}): GoalFacts {
  return {
    goalId: 'g-read',
    title: 'Read 300 pages',
    categoryName: 'Reading',
    unit: 'pages',
    frequencyType: 'total',
    goalType: 'accumulation',
    target: 300,
    done: 60,
    percentage: 20,
    paceDelta: -90,
    neededToday: 30,
    daysLeft: 21,
    requiredPerDay: 11.43,
    paceGapPct: 30,
    ...overrides,
  };
}

/** `quiet` whole days before NOW's date (10 Dec) */
const lastActiveQuiet = (quiet: number) => {
  const d = new Date(Date.UTC(2026, 11, 10 - quiet));
  return d.toISOString().slice(0, 10);
};

beforeEach(() => {
  jest.clearAllMocks();
  mockQuery.mockResolvedValue({ rowCount: 1, rows: [] });
  mockGoalFacts.mockResolvedValue([goal()]);
  mockLapseEmail.mockImplementation((input: { step: string }) => ({
    subject: `subject ${input.step}`,
    html: '<p>html</p>',
    text: `first line ${input.step}\nsecond line`,
  }));
});

describe('lapseJourney.due', () => {
  it('is due only in the member check-in hour', () => {
    expect(lapseJourney.due(user({ localHour: 9 }), NOW)).toBe(true);
    expect(lapseJourney.due(user({ localHour: 8 }), NOW)).toBe(false);
    expect(lapseJourney.due(user({ localHour: 10 }), NOW)).toBe(false);
  });

  it('follows the usual log hour when smart timing is on, else the reminder hour', () => {
    const smart = user({ smartTiming: true, usualLogHour: 20, reminderHour: 9, localHour: 20 });
    expect(lapseJourney.due(smart, NOW)).toBe(true);
    expect(lapseJourney.due({ ...smart, localHour: 9 }, NOW)).toBe(false);
    // smart timing with no learned hour falls back to the reminder hour
    expect(lapseJourney.due(user({ smartTiming: true, usualLogHour: null, localHour: 9 }), NOW)).toBe(true);
    // smart timing off ignores the learned hour
    expect(lapseJourney.due(user({ smartTiming: false, usualLogHour: 20, localHour: 20 }), NOW)).toBe(false);
  });

  it('is never due once reminders are paused (after day 14)', () => {
    expect(lapseJourney.due(user({ remindersPausedAt: new Date('2026-12-01T00:00:00Z') }), NOW)).toBe(false);
  });

  it('keeps the exported name', () => {
    expect(lapseJourney.name).toBe('lapse_journey');
  });
});

describe('lapseJourney.build: which step', () => {
  async function build(quiet: number | null, u: PlannerUser = user()) {
    mockLastActive.mockResolvedValue(quiet === null ? null : lastActiveQuiet(quiet));
    return lapseJourney.build(u, NOW);
  }

  it.each([0, 1, 2])('sends nothing after %i quiet days', async (quiet) => {
    expect(await build(quiet)).toEqual([]);
  });

  it('sends nothing for a member who never logged: that is the planning journey', async () => {
    expect(await build(null)).toEqual([]);
    expect(mockGoalFacts).not.toHaveBeenCalled();
  });

  it.each([3, 4, 5, 6])('day %i is the push step', async (quiet) => {
    const messages = await build(quiet);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ kind: 'lapse_d3', channel: 'push' });
  });

  it.each([7, 8, 13])('day %i is the day-7 email step', async (quiet) => {
    const messages = await build(quiet);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ kind: 'lapse_d7', channel: 'email' });
  });

  it.each([14, 15, 40])('day %i is the day-14 email step', async (quiet) => {
    const messages = await build(quiet);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ kind: 'lapse_d14', channel: 'email' });
  });

  it('a future last-active date (a backdated-forward log) is not a lapse', async () => {
    mockLastActive.mockResolvedValue('2026-12-12');
    expect(await lapseJourney.build(user(), NOW)).toEqual([]);
  });
});

describe('lapseJourney.build: day 3 push', () => {
  it('names the focus goal and the smallest log, keyed to the first quiet day', async () => {
    mockLastActive.mockResolvedValue('2026-12-07');
    mockGoalFacts.mockResolvedValue([goal()]);
    const [m] = await lapseJourney.build(user(), NOW);
    expect(mockGoalFacts).toHaveBeenCalledWith('u1', '2026-12-10', { memberDay: '2026-12-10' });
    expect(m).toMatchObject({
      kind: 'lapse_d3',
      channel: 'push',
      dedupeKey: 'lapse:2026-12-08:d3',
      sentFor: '2026-12-10',
      title: 'Pick up where you left off',
      tag: 'welcome_back',
    });
    // half a day's pace of 11.43/day, as a nice amount
    expect(m.url).toBe('/?log=g-read&amount=6');
    expect(m.actions).toEqual([{ action: 'log', title: 'Log 6 pages' }]);
  });

  it('still sends, with no log button, when there are no goals', async () => {
    mockLastActive.mockResolvedValue('2026-12-07');
    mockGoalFacts.mockResolvedValue([]);
    const [m] = await lapseJourney.build(user(), NOW);
    expect(m.kind).toBe('lapse_d3');
    expect(m.url).toBe('/');
    expect(m.actions).toBeUndefined();
  });

  it('skips a measurement goal and picks one that has an amount', async () => {
    mockLastActive.mockResolvedValue('2026-12-07');
    mockGoalFacts.mockResolvedValue([
      goal({ goalId: 'weight', goalType: 'measurement', neededToday: 0, requiredPerDay: 0, paceGapPct: 50 }),
      goal({ goalId: 'run', unit: 'miles', neededToday: 2, requiredPerDay: 2, paceGapPct: 5 }),
    ]);
    const [m] = await lapseJourney.build(user(), NOW);
    expect(m.url).toContain('/?log=run');
  });

  it('is the same key on every run of the lapse, whatever the quiet day count', async () => {
    mockLastActive.mockResolvedValue('2026-12-07');
    const first = await lapseJourney.build(user(), NOW);
    const later = await lapseJourney.build(user(), new Date(NOW.getTime() + 24 * 3_600_000 - 3_600_000)); // 13:00 UTC on the 11th: day 4
    expect(later[0].dedupeKey).toBe(first[0].dedupeKey);
  });
});

describe('lapseJourney.build: day 7 and 14 emails', () => {
  it('day 7: the email carries the subject, first line, goals and the smallest step', async () => {
    mockLastActive.mockResolvedValue('2026-12-03');
    const goals = [goal()];
    mockGoalFacts.mockResolvedValue(goals);
    const [m] = await lapseJourney.build(user(), NOW);
    expect(mockLapseEmail).toHaveBeenCalledWith({
      userId: 'u1',
      step: 'd7',
      name: 'Sam',
      goals,
      smallStep: '6 pages',
    });
    expect(m).toMatchObject({
      kind: 'lapse_d7',
      channel: 'email',
      dedupeKey: 'lapse:2026-12-04:d7',
      sentFor: '2026-12-10',
      title: 'subject d7',
      body: 'first line d7',
      email: { subject: 'subject d7', html: '<p>html</p>' },
    });
    expect(mockQuery).not.toHaveBeenCalled(); // day 7 doesn't pause anything
  });

  it('omits smallStep when no goal has an amount', async () => {
    mockLastActive.mockResolvedValue('2026-12-03');
    mockGoalFacts.mockResolvedValue([]);
    await lapseJourney.build(user(), NOW);
    expect(mockLapseEmail.mock.calls[0][0].smallStep).toBeUndefined();
  });

  it('day 14: sends the email and pauses reminders once', async () => {
    mockLastActive.mockResolvedValue('2026-11-26');
    const [m] = await lapseJourney.build(user(), NOW);
    expect(m).toMatchObject({ kind: 'lapse_d14', channel: 'email', dedupeKey: 'lapse:2026-11-27:d14', title: 'subject d14' });
    expect(mockQuery).toHaveBeenCalledTimes(1);
    expect(mockQuery.mock.calls[0][0]).toMatch(/UPDATE users SET reminders_paused_at/);
    expect(mockQuery.mock.calls[0][0]).toMatch(/reminders_paused_at IS NULL/);
    expect(mockQuery.mock.calls[0][1]).toEqual(['u1', NOW]);
  });

  it('the key survives a month boundary and the year end', async () => {
    mockLastActive.mockResolvedValue('2026-12-03');
    const dec = await lapseJourney.build(user(), NOW);
    expect(dec[0].dedupeKey).toBe('lapse:2026-12-04:d7');
    // last active 29 Dec, now 5 Jan: day 7, lapse started 30 Dec
    mockLastActive.mockResolvedValue('2026-12-29');
    const jan = await lapseJourney.build(user(), new Date('2027-01-05T14:00:00Z'));
    expect(jan[0]).toMatchObject({ kind: 'lapse_d7', dedupeKey: 'lapse:2026-12-30:d7' });
  });

  it('a quiet stretch across February counts real days', async () => {
    // last active 25 Feb 2027 (not a leap year); on 4 Mar that is 7 days
    mockLastActive.mockResolvedValue('2027-02-25');
    const [m] = await lapseJourney.build(user(), new Date('2027-03-04T14:00:00Z'));
    expect(m).toMatchObject({ kind: 'lapse_d7', dedupeKey: 'lapse:2027-02-26:d7' });
  });
});

describe('lapseJourney: member clocks', () => {
  // 03:30 UTC on 10 Dec is 09:00 in Kolkata (+5:30) but still 22:30 on the 9th in New York
  const KOLKATA_NOW = new Date('2026-12-10T03:30:00Z');

  it('uses the group date for the quiet days and the member date for sentFor', async () => {
    mockLastActive.mockResolvedValue('2026-12-06'); // group today is the 9th: 3 quiet days
    const [m] = await lapseJourney.build(
      user({ timezone: 'Asia/Kolkata', localDate: '2026-12-10', localHour: 9 }),
      KOLKATA_NOW,
    );
    expect(m).toMatchObject({ kind: 'lapse_d3', sentFor: '2026-12-10', dedupeKey: 'lapse:2026-12-07:d3' });
    expect(mockGoalFacts).toHaveBeenCalledWith('u1', '2026-12-09', { memberDay: '2026-12-10' });
  });

  it('is due in the member hour on a :30 zone', () => {
    expect(lapseJourney.due(user({ timezone: 'Asia/Kolkata', localHour: 9 }), KOLKATA_NOW)).toBe(true);
  });
});
