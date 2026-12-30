const mockQuery = jest.fn();
jest.mock('../../../db/pool', () => ({ pool: { query: (...args: unknown[]) => mockQuery(...args) } }));
// The group's clock, so the dates in these tests don't depend on the machine's TZ
jest.mock('../../../config', () => ({ config: { timezone: 'America/New_York' } }));

const mockGoalFacts = jest.fn();
jest.mock('../facts', () => ({
  ...jest.requireActual('../facts'),
  goalFacts: (...args: unknown[]) => mockGoalFacts(...args),
}));

const mockPlanningEmail = jest.fn();
jest.mock('../emails', () => ({ planningEmail: (...args: unknown[]) => mockPlanningEmail(...args) }));

import { planningJourney } from '../triggers/planningJourney';
import type { GoalFacts, PlannerUser } from '../types';

/** The instant the group's clock (New York, EST in winter) reads `date` `hour`:00 */
const nyAt = (date: string, hour: number) => new Date(Date.parse(`${date}T00:00:00Z`) + (hour + 5) * 3_600_000);

function user(overrides: Partial<PlannerUser> = {}): PlannerUser {
  return {
    id: 'u1',
    groupId: 'g1',
    displayName: 'Sam',
    timezone: 'America/New_York',
    localDate: '2026-12-03',
    localHour: 19,
    smartTiming: false,
    usualLogHour: null,
    reminderHour: 9,
    pushRemindersEnabled: true,
    remindersPausedAt: null,
    createdAt: new Date('2026-06-01T00:00:00Z'),
    ...overrides,
  };
}

/** A member on their own clock: `date` `hour` in New York */
const ny = (date: string, hour: number, overrides: Partial<PlannerUser> = {}) =>
  user({ localDate: date, localHour: hour, ...overrides });

function goal(overrides: Partial<GoalFacts> = {}): GoalFacts {
  return {
    goalId: 'g-read',
    title: 'Read 300 pages',
    categoryName: 'Reading',
    unit: 'pages',
    frequencyType: 'total',
    goalType: 'accumulation',
    target: 300,
    done: 150,
    percentage: 50,
    paceDelta: 10,
    neededToday: 0,
    daysLeft: 3,
    requiredPerDay: 5,
    paceGapPct: 0,
    ...overrides,
  };
}

/** Goals this month (the period of `thisMonth`) and in the month before; both default to none */
let thisMonthGoals: GoalFacts[];
let lastMonthGoals: GoalFacts[];
let goalCount: number;
let currentPeriod: string;

beforeEach(() => {
  jest.clearAllMocks();
  thisMonthGoals = [];
  lastMonthGoals = [];
  goalCount = 0;
  currentPeriod = '';
  mockQuery.mockImplementation(async () => ({ rows: [{ n: String(goalCount) }] }));
  mockGoalFacts.mockImplementation(async (_userId: string, date: string) =>
    date.slice(0, 7) === currentPeriod ? thisMonthGoals : lastMonthGoals,
  );
  mockPlanningEmail.mockImplementation((input: { monthLabel: string }) => ({
    subject: `Your ${input.monthLabel}, ready to go`,
    html: '<p>html</p>',
    text: `first line\nsecond line`,
  }));
});

/** Builds at `date` `hour` on the group's clock for a member who lives there */
function buildAt(date: string, hour: number, overrides: Partial<PlannerUser> = {}) {
  currentPeriod = date.slice(0, 7);
  return planningJourney.build(ny(date, hour, overrides), nyAt(date, hour));
}

describe('planningJourney.due', () => {
  const NOW = nyAt('2026-12-03', 19);

  it('is due in the evening hour (pushes) and the morning hour (the email)', () => {
    expect(planningJourney.due(user({ localHour: 19 }), NOW)).toBe(true);
    expect(planningJourney.due(user({ localHour: 10 }), NOW)).toBe(true);
    expect(planningJourney.due(user({ localHour: 9 }), NOW)).toBe(false);
    expect(planningJourney.due(user({ localHour: 20 }), NOW)).toBe(false);
  });

  it('is not due while reminders are paused (the lapse journey said goodbye)', () => {
    expect(planningJourney.due(user({ remindersPausedAt: new Date('2026-12-01T00:00:00Z') }), NOW)).toBe(false);
  });

  it('keeps the exported name', () => {
    expect(planningJourney.name).toBe('planning_journey');
  });
});

describe('planning_joined: joined with no goals', () => {
  const createdAt = new Date('2026-12-02T15:00:00Z'); // 10:00 on the 2nd, New York

  it('day 1 (the day after joining), evening: step 1', async () => {
    const [m] = await buildAt('2026-12-03', 19, { createdAt });
    expect(m).toMatchObject({
      kind: 'planning_joined',
      channel: 'push',
      dedupeKey: 'planning:2026-12:joined1',
      sentFor: '2026-12-03',
      title: 'What do you want to do in December?',
    });
    expect(mockQuery.mock.calls[0][1]).toEqual(['u1', '2026-12-01', '2026-12-31']);
  });

  it('day 3, evening: step 3', async () => {
    const [m] = await buildAt('2026-12-05', 19, { createdAt });
    expect(m).toMatchObject({
      kind: 'planning_joined',
      dedupeKey: 'planning:2026-12:joined3',
      title: "Ready to set December's goals?",
    });
  });

  it('catches up: day 2 is still step 1, days 4 to 6 are step 3', async () => {
    expect((await buildAt('2026-12-04', 19, { createdAt }))[0].dedupeKey).toBe('planning:2026-12:joined1');
    expect((await buildAt('2026-12-08', 19, { createdAt }))[0].dedupeKey).toBe('planning:2026-12:joined3');
  });

  it('sends nothing on the day of joining, or after the first week', async () => {
    expect(await buildAt('2026-12-02', 19, { createdAt })).toEqual([]);
    expect(await buildAt('2026-12-09', 19, { createdAt })).toEqual([]);
  });

  it('sends nothing once they have set a goal this month', async () => {
    goalCount = 1;
    expect(await buildAt('2026-12-03', 19, { createdAt })).toEqual([]);
  });

  it("counts the day they joined on the member's clock, not the group's", async () => {
    // 02:00 UTC on 2 Dec is the evening of the 1st in New York but already the 2nd in Kolkata (07:30)
    const joined = new Date('2026-12-02T02:00:00Z');
    const kolkata = (localDate: string) =>
      planningJourney.build(
        user({ timezone: 'Asia/Kolkata', localDate, localHour: 19, createdAt: joined }),
        // 19:00 in Kolkata is 13:30 UTC; the group's date is the same or one earlier
        new Date(`${localDate}T13:30:00Z`),
      );
    currentPeriod = '2026-12';
    expect(await kolkata('2026-12-02')).toEqual([]); // joined that day (Kolkata)
    expect((await kolkata('2026-12-03'))[0].dedupeKey).toBe('planning:2026-12:joined1');
  });

  it('a member who joined at the end of last month gets the journey in the new month', async () => {
    // Joined 30 Nov; on 2 Dec it is day 2 and December has no goals
    const [m] = await buildAt('2026-12-02', 19, { createdAt: new Date('2026-11-30T15:00:00Z') });
    expect(m.dedupeKey).toBe('planning:2026-12:joined1');
  });

  it('not at other hours', async () => {
    expect(await buildAt('2026-12-03', 18, { createdAt })).toEqual([]);
  });
});

describe('planning_month_end: three days before the month ends', () => {
  it('sends in the evening, with how many goals are on track', async () => {
    thisMonthGoals = [goal(), goal({ goalId: 'b', paceDelta: -4, percentage: 20 }), goal({ goalId: 'c', paceDelta: 0 })];
    goalCount = 3;
    const [m] = await buildAt('2026-11-27', 19);
    expect(m).toMatchObject({
      kind: 'planning_month_end',
      channel: 'push',
      dedupeKey: 'planning:2026-11:month_end',
      sentFor: '2026-11-27',
    });
    expect(m.title).toBe('November wraps up Monday');
    expect(m.body).toContain("You're on track for 2 of 3 goals.");
    expect(m.body).toContain('Plan December');
  });

  it('counts a finished goal as on track', async () => {
    thisMonthGoals = [goal({ paceDelta: -3, percentage: 100 })];
    const [m] = await buildAt('2026-11-27', 19);
    expect(m.body).toContain('Your goal is on track.');
  });

  it('is skipped for members with no goals this month', async () => {
    expect(await buildAt('2026-11-27', 19)).toEqual([]);
  });

  it('catches up on the last 3 days, not before', async () => {
    thisMonthGoals = [goal()];
    expect(await buildAt('2026-11-26', 19)).toEqual([]);
    for (const day of ['2026-11-27', '2026-11-28', '2026-11-29']) {
      expect((await buildAt(day, 19))[0].dedupeKey).toBe('planning:2026-11:month_end');
    }
    expect(await buildAt('2026-11-30', 19)).toEqual([]);
  });

  it('finds the month end in February, 30-day and 31-day months, and December', async () => {
    thisMonthGoals = [goal()];
    // 2027 is not a leap year: Feb has 28 days, so 3 days before is the 25th
    expect((await buildAt('2027-02-25', 19))[0].dedupeKey).toBe('planning:2027-02:month_end');
    expect(await buildAt('2027-02-24', 19)).toEqual([]);
    // 2028 is a leap year: the 26th
    expect((await buildAt('2028-02-26', 19))[0].dedupeKey).toBe('planning:2028-02:month_end');
    expect(await buildAt('2028-02-25', 19)).toEqual([]);
    // 31-day month
    expect((await buildAt('2026-12-28', 19))[0]).toMatchObject({ dedupeKey: 'planning:2026-12:month_end' });
  });

  it('December names January as the month to plan', async () => {
    thisMonthGoals = [goal()];
    const [m] = await buildAt('2026-12-28', 19);
    expect(m.title).toMatch(/^December wraps up/);
    expect(m.body).toContain('Plan January');
  });

  it('uses the group date with the member hour: a Kolkata member at 19:00 local', async () => {
    thisMonthGoals = [goal()];
    currentPeriod = '2026-11';
    // 19:00 on 28 Nov in Kolkata is 13:30 UTC, which is 08:30 on the 28th in New York
    const [m] = await planningJourney.build(
      user({ timezone: 'Asia/Kolkata', localDate: '2026-11-28', localHour: 19 }),
      new Date('2026-11-28T13:30:00Z'),
    );
    expect(m).toMatchObject({ kind: 'planning_month_end', sentFor: '2026-11-28' });
    expect(mockGoalFacts).toHaveBeenCalledWith('u1', '2026-11-28', { oneMonthOnly: true });
  });
});

describe('planning_no_goals: the 3rd, no goals yet, goals last month', () => {
  const nov = [
    goal({ goalId: 'r', categoryName: 'Reading', target: 300, unit: 'pages' }),
    goal({ goalId: 'u', categoryName: 'Running', target: 30, unit: 'miles', percentage: 100, done: 30 }),
  ];

  it('names last month\'s goals', async () => {
    lastMonthGoals = nov;
    const [m] = await buildAt('2026-12-03', 19);
    expect(m).toMatchObject({
      kind: 'planning_no_goals',
      channel: 'push',
      dedupeKey: 'planning:2026-12:no_goals',
      sentFor: '2026-12-03',
      title: 'December has no goals yet',
    });
    expect(m.body).toContain('Reading 300 pages');
    expect(m.body).toContain('Running 30 miles');
    expect(mockGoalFacts).toHaveBeenCalledWith('u1', '2026-11-30', { oneMonthOnly: true });
  });

  it('falls back to the goal title when there is no category', async () => {
    lastMonthGoals = [goal({ categoryName: null, title: 'Stretch', target: 20, unit: 'minutes' })];
    const [m] = await buildAt('2026-12-03', 19);
    expect(m.body).toContain('Stretch 20 minutes');
  });

  it('passes the goal frequency so a daily goal says "a day"', async () => {
    lastMonthGoals = [goal({ frequencyType: 'daily', target: 10, unit: 'pages' })];
    const [m] = await buildAt('2026-12-03', 19);
    expect(m.body).toContain('10 pages a day');
  });

  it('catches up on the 4th to the 6th, not before the 3rd or after the 6th', async () => {
    lastMonthGoals = nov;
    expect(await buildAt('2026-12-02', 19)).toEqual([]);
    for (const day of ['2026-12-03', '2026-12-04', '2026-12-06']) {
      expect((await buildAt(day, 19))[0].dedupeKey).toBe('planning:2026-12:no_goals');
    }
    expect(await buildAt('2026-12-07', 19)).toEqual([]);
  });

  it('is skipped when they have goals this month', async () => {
    lastMonthGoals = nov;
    goalCount = 2;
    expect(await buildAt('2026-12-03', 19)).toEqual([]);
  });

  it('is skipped when they had no goals last month (nothing to name)', async () => {
    expect(await buildAt('2026-12-03', 19)).toEqual([]);
  });

  it('January looks at December, and March at February', async () => {
    lastMonthGoals = nov;
    await buildAt('2027-01-03', 19);
    expect(mockGoalFacts).toHaveBeenCalledWith('u1', '2026-12-31', { oneMonthOnly: true });
    await buildAt('2027-03-03', 19);
    expect(mockGoalFacts).toHaveBeenCalledWith('u1', '2027-02-28', { oneMonthOnly: true });
    await buildAt('2028-03-03', 19);
    expect(mockGoalFacts).toHaveBeenCalledWith('u1', '2028-02-29', { oneMonthOnly: true });
  });

  it('a new member in their 3-day nudge gets that one, not both on the same evening', async () => {
    lastMonthGoals = nov;
    // Joined 30 Nov (day 3 is 3 Dec), no goals in December, goals in November
    const messages = await buildAt('2026-12-03', 19, { createdAt: new Date('2026-11-30T15:00:00Z') });
    expect(messages.map((m) => m.kind)).toEqual(['planning_joined']);
  });
});

describe('planning_email: the 7th, still no goals', () => {
  const nov = [
    goal({ goalId: 'r', categoryName: 'Reading', target: 300, unit: 'pages', percentage: 100, done: 300 }),
    goal({ goalId: 'u', categoryName: 'Running', target: 30, unit: 'miles', percentage: 40, done: 12 }),
  ];

  it('emails last month\'s result with suggestions from last month\'s goals, in the morning', async () => {
    lastMonthGoals = nov;
    const [m] = await buildAt('2026-12-07', 10);
    expect(mockPlanningEmail).toHaveBeenCalledWith({
      userId: 'u1',
      name: 'Sam',
      monthLabel: 'December',
      lastMonth: { done: 1, total: 2, label: 'November' },
      suggestions: [
        { title: 'Reading', target: 300, unit: 'pages' },
        { title: 'Running', target: 30, unit: 'miles' },
      ],
    });
    expect(m).toMatchObject({
      kind: 'planning_email',
      channel: 'email',
      dedupeKey: 'planning:2026-12:email',
      sentFor: '2026-12-07',
      title: 'Your December, ready to go',
      body: 'first line',
      url: '/',
      email: { subject: 'Your December, ready to go', html: '<p>html</p>' },
    });
  });

  it('catches up on the 8th and 9th, not before the 7th or after the 9th', async () => {
    lastMonthGoals = nov;
    expect(await buildAt('2026-12-06', 10)).toEqual([]);
    for (const day of ['2026-12-07', '2026-12-08', '2026-12-09']) {
      expect((await buildAt(day, 10))[0].dedupeKey).toBe('planning:2026-12:email');
    }
    expect(await buildAt('2026-12-10', 10)).toEqual([]);
  });

  it('is skipped when they have set goals, or had none last month', async () => {
    lastMonthGoals = nov;
    goalCount = 1;
    expect(await buildAt('2026-12-07', 10)).toEqual([]);
    goalCount = 0;
    lastMonthGoals = [];
    expect(await buildAt('2026-12-07', 10)).toEqual([]);
  });

  it('labels last month in the new year', async () => {
    lastMonthGoals = nov;
    await buildAt('2027-01-07', 10);
    expect(mockPlanningEmail.mock.calls[0][0]).toMatchObject({
      monthLabel: 'January',
      lastMonth: { done: 1, total: 2, label: 'December' },
    });
    expect(mockGoalFacts).toHaveBeenCalledWith('u1', '2026-12-31', { oneMonthOnly: true });
  });

  it('the push hour sends the pushes only and the email hour the email only', async () => {
    lastMonthGoals = nov;
    expect(await buildAt('2026-12-07', 19)).toEqual([]); // the 3rd-6th push window has closed
    expect(await buildAt('2026-12-04', 10)).toEqual([]); // no email on the 4th
  });
});
