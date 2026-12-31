const mockQuery = jest.fn();
jest.mock('../../../db/pool', () => ({ pool: { query: (...args: unknown[]) => mockQuery(...args) } }));
jest.mock('../../../config', () => ({ config: { timezone: 'America/New_York' } }));
jest.mock('../facts', () => ({
  ...jest.requireActual('../facts'),
  goalFacts: jest.fn(),
  loggedToday: jest.fn(),
}));
jest.mock('../activity', () => ({
  ...jest.requireActual('../activity'),
  lastActiveDate: jest.fn(),
}));

import { appHour, appToday } from '../../appClock';
import { goalFacts, loggedToday } from '../facts';
import { lastActiveDate } from '../activity';
import { paceCheckin } from '../triggers/paceCheckin';
import type { GoalFacts, PlannerUser } from '../types';

const mockGoalFacts = goalFacts as jest.Mock;
const mockLoggedToday = loggedToday as jest.Mock;
const mockLastActive = lastActiveDate as jest.Mock;

/** A member on their own clock at `now`, built the way the planner builds one. */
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

const goal = (over: Partial<GoalFacts> = {}): GoalFacts => ({
  goalId: 'goal-1',
  title: 'Read 300 pages',
  categoryName: 'Reading',
  unit: 'pages',
  frequencyType: 'total',
  goalType: 'accumulation',
  target: 300,
  done: 100,
  percentage: 33,
  paceDelta: -40,
  neededToday: 12,
  daysLeft: 14,
  requiredPerDay: 14,
  paceGapPct: 13,
  ...over,
});

// 2026-12-17T13:00Z is 08:00 in New York and 18:30 in Kolkata
const NOW = new Date('2026-12-17T13:00:00Z');
const NY = 'America/New_York';
const KOLKATA = 'Asia/Kolkata';

const at = (iso: string) => new Date(iso);

beforeEach(() => {
  mockQuery.mockReset();
  mockQuery.mockResolvedValue({ rows: [] });
  mockGoalFacts.mockReset();
  mockGoalFacts.mockResolvedValue([goal()]);
  mockLoggedToday.mockReset();
  mockLoggedToday.mockResolvedValue(false);
  mockLastActive.mockReset();
  mockLastActive.mockResolvedValue('2026-12-16');
});

describe('paceCheckin.due', () => {
  it('has the name the planner and logs use', () => {
    expect(paceCheckin.name).toBe('pace_checkin');
  });

  it('with smart timing, is due for the whole local hour the member usually logs in (a :30 zone)', () => {
    const due = (iso: string) => paceCheckin.due(member(at(iso), KOLKATA, { usualLogHour: 18 }), at(iso));
    // 12:30Z = 18:00 IST, 13:00Z = 18:30 IST, 13:15Z = 18:45 IST
    expect(due('2026-12-17T12:30:00Z')).toBe(true);
    expect(due('2026-12-17T13:00:00Z')).toBe(true);
    expect(due('2026-12-17T13:15:00Z')).toBe(true);
    // 13:30Z = 19:00 IST; 12:15Z = 17:45 IST
    expect(due('2026-12-17T13:30:00Z')).toBe(false);
    expect(due('2026-12-17T12:15:00Z')).toBe(false);
  });

  it('reads the hour on the member\'s clock, not the group\'s', () => {
    // 13:00Z is 08:00 in New York, so an 18:00 member there is not due yet
    expect(paceCheckin.due(member(NOW, NY, { usualLogHour: 18 }), NOW)).toBe(false);
    const evening = at('2026-12-17T23:00:00Z');
    expect(paceCheckin.due(member(evening, NY, { usualLogHour: 18 }), evening)).toBe(true);
  });

  it('with smart timing off, ignores the learned hour and uses the fixed reminder hour', () => {
    const settings = { smartTiming: false, usualLogHour: 18, reminderHour: 8 };
    expect(paceCheckin.due(member(NOW, KOLKATA, settings), NOW)).toBe(false); // 18:30 local
    const morning = at('2026-12-17T02:30:00Z'); // 08:00 IST
    expect(paceCheckin.due(member(morning, KOLKATA, settings), morning)).toBe(true);
  });

  it('with smart timing on but nothing learned yet, falls back to the reminder hour', () => {
    expect(paceCheckin.due(member(NOW, NY, { usualLogHour: null, reminderHour: 8 }), NOW)).toBe(true);
    expect(paceCheckin.due(member(NOW, NY, { usualLogHour: null, reminderHour: 9 }), NOW)).toBe(false);
  });

  it('is never due when push reminders are off or paused', () => {
    expect(paceCheckin.due(member(NOW, NY, { reminderHour: 8, pushRemindersEnabled: false }), NOW)).toBe(false);
    expect(
      paceCheckin.due(member(NOW, NY, { reminderHour: 8, remindersPausedAt: at('2026-12-10T00:00:00Z') }), NOW),
    ).toBe(false);
  });
});

describe('paceCheckin.build', () => {
  const user = () => member(NOW, NY, { reminderHour: 8 });

  it('sends one push naming the focus goal, keyed by the member\'s local date', async () => {
    const [msg, ...rest] = await paceCheckin.build(user(), NOW);
    expect(rest).toEqual([]);
    expect(msg).toMatchObject({
      kind: 'pace_checkin',
      channel: 'push',
      dedupeKey: 'pace_checkin:2026-12-17',
      sentFor: '2026-12-17',
      goalId: 'goal-1',
    });
    expect(msg.title).toContain('12 pages');
    expect(msg.url).toContain('goal-1');
    expect(msg.body.length).toBeGreaterThan(0);
  });

  it('reads goals on the group clock and "logged today" on the member\'s clock', async () => {
    // At 20:00Z Kolkata is already on the 18th while the group (New York) is still on the 17th
    const late = at('2026-12-17T20:00:00Z');
    const kolkata = member(late, KOLKATA, { usualLogHour: 1 });
    expect(kolkata.localDate).toBe('2026-12-18');
    const [msg] = await paceCheckin.build(kolkata, late);
    expect(mockLoggedToday).toHaveBeenCalledWith('u1', '2026-12-18', KOLKATA);
    expect(mockGoalFacts).toHaveBeenCalledWith('u1', '2026-12-17', { memberDay: '2026-12-18' });
    expect(mockLastActive).toHaveBeenCalledWith('u1', '2026-12-18');
    expect(msg.dedupeKey).toBe('pace_checkin:2026-12-18');
    expect(msg.sentFor).toBe('2026-12-18');
  });

  it('sends nothing when the member already logged today', async () => {
    mockLoggedToday.mockResolvedValue(true);
    expect(await paceCheckin.build(user(), NOW)).toEqual([]);
    expect(mockGoalFacts).not.toHaveBeenCalled();
  });

  it('leaves a lapsing member (3+ quiet days) to the lapse journey', async () => {
    mockLastActive.mockResolvedValue('2026-12-14'); // 3 days before the 17th
    expect(await paceCheckin.build(user(), NOW)).toEqual([]);
    mockLastActive.mockResolvedValue('2026-12-15'); // 2 days: still a normal check-in
    expect(await paceCheckin.build(user(), NOW)).toHaveLength(1);
  });

  it('sends nothing to a member who never logged and has no goals', async () => {
    mockLastActive.mockResolvedValue(null);
    mockGoalFacts.mockResolvedValue([]);
    expect(await paceCheckin.build(user(), NOW)).toEqual([]);
  });

  it('still checks in a member who has goals but has not logged yet', async () => {
    mockLastActive.mockResolvedValue(null);
    expect(await paceCheckin.build(user(), NOW)).toHaveLength(1);
  });

  it('sends nothing when every goal is on pace or done', async () => {
    mockGoalFacts.mockResolvedValue([goal({ neededToday: 0, paceDelta: 3, paceGapPct: 0 })]);
    expect(await paceCheckin.build(user(), NOW)).toEqual([]);
  });

  it('picks the goal that is furthest behind', async () => {
    mockGoalFacts.mockResolvedValue([
      goal({ goalId: 'a', categoryName: 'Reading', paceGapPct: 5 }),
      goal({ goalId: 'b', categoryName: 'Running', unit: 'km', neededToday: 4, paceGapPct: 30 }),
    ]);
    const [msg] = await paceCheckin.build(user(), NOW);
    expect(msg.goalId).toBe('b');
  });

  describe('back-off', () => {
    const sent = (dates: string[], opened: (string | null)[] = dates.map(() => null)) => ({
      rows: dates.map((d, i) => ({ sent_for: d, opened_at: opened[i] })),
    });

    it('reads the last five sent pace check-ins of this member', async () => {
      await paceCheckin.build(user(), NOW);
      const [sql, params] = mockQuery.mock.calls[0];
      expect(sql).toContain('notification_log');
      expect(sql).toContain("notification_type = 'pace_checkin'");
      expect(sql).toContain("status = 'sent'");
      expect(sql).toContain('LIMIT 5');
      expect(params).toEqual(['u1']);
    });

    it('goes to every other day: skips when yesterday had a check-in and the last five went unopened', async () => {
      mockQuery.mockResolvedValue(sent(['2026-12-16', '2026-12-14', '2026-12-12', '2026-12-10', '2026-12-08']));
      expect(await paceCheckin.build(user(), NOW)).toEqual([]);
    });

    it('sends again the day after a skipped day', async () => {
      mockQuery.mockResolvedValue(sent(['2026-12-15', '2026-12-13', '2026-12-11', '2026-12-09', '2026-12-07']));
      expect(await paceCheckin.build(user(), NOW)).toHaveLength(1);
    });

    it('does not back off when any of the last five was opened', async () => {
      mockQuery.mockResolvedValue(
        sent(['2026-12-16', '2026-12-14', '2026-12-12', '2026-12-10', '2026-12-08'], [null, null, '2026-12-12T20:01:00Z', null, null]),
      );
      expect(await paceCheckin.build(user(), NOW)).toHaveLength(1);
    });

    it('does not back off with fewer than five check-ins on record', async () => {
      mockQuery.mockResolvedValue(sent(['2026-12-16', '2026-12-15', '2026-12-14', '2026-12-13']));
      expect(await paceCheckin.build(user(), NOW)).toHaveLength(1);
    });

    it('uses the member\'s local yesterday', async () => {
      // 20:00Z on the 17th is already the 18th in Kolkata, so their yesterday is the 17th
      const late = at('2026-12-17T20:00:00Z');
      const kolkata = member(late, KOLKATA, { usualLogHour: 1 });
      mockQuery.mockResolvedValue(sent(['2026-12-17', '2026-12-15', '2026-12-13', '2026-12-11', '2026-12-09']));
      expect(await paceCheckin.build(kolkata, late)).toEqual([]);
    });

    it('is not tripped by today\'s own row on a later run in the same hour', async () => {
      mockQuery.mockResolvedValue(sent(['2026-12-17', '2026-12-15', '2026-12-13', '2026-12-11', '2026-12-09']));
      // deliver() dedupes the repeat send; the trigger itself still produces the message
      expect(await paceCheckin.build(user(), NOW)).toHaveLength(1);
    });
  });
});
