jest.mock('../../../db/pool', () => ({ pool: { query: jest.fn() } }));
const mockSendPush = jest.fn();
jest.mock('../../pushService', () => ({ sendPushPayload: (...args: unknown[]) => mockSendPush(...args) }));
const mockSendEmail = jest.fn();
jest.mock('../../emailService', () => ({ sendEmail: (...args: unknown[]) => mockSendEmail(...args) }));

import { pool } from '../../../db/pool';
import { registry } from '../../../metrics';
import { deliver, flushQueue, inQuietHours } from '../dispatcher';
import type { Message } from '../types';

const mockQuery = pool.query as jest.Mock;

// 15:00 UTC on a Sunday: 10:00 in New York, 16:00 in London, 00:00 (Mon) in Tokyo
const NOW = new Date('2026-12-06T15:00:00Z');

const member = {
  notification_channels: {},
  timezone: 'UTC',
  quiet_start: 22,
  quiet_end: 7,
  daily_cap: 2,
  reminders_paused_at: null as Date | null,
  push_reminders_enabled: true,
};

const pace: Message = {
  kind: 'pace_checkin',
  channel: 'push',
  dedupeKey: 'pace_checkin:2026-12-06',
  sentFor: '2026-12-06',
  title: 'Reading: 12 pages keeps you on pace',
  body: "You're 4 pages behind.",
  url: '/?log=g1&amount=12',
  tag: 'pace',
  actions: [{ action: 'log', title: 'Log 12 pages' }],
  goalId: '44444444-4444-4444-8444-444444444444',
};

interface World {
  member?: Partial<typeof member> | null;
  sentToday?: number;
  claimed?: boolean;
  email?: string | null;
}

/** Answers each query by what it is for, and remembers the calls. */
function world(w: World = {}) {
  mockQuery.mockImplementation(async (sql: string) => {
    if (/FROM users WHERE id = \$1/.test(sql)) {
      return { rows: w.member === null ? [] : [{ ...member, ...w.member }] };
    }
    if (/COUNT\(\*\)/.test(sql)) return { rows: [{ n: w.sentToday ?? 0 }] };
    if (/INSERT INTO notification_log/.test(sql)) {
      return { rows: w.claimed === false ? [] : [{ id: 'nid-1' }] };
    }
    if (/JOIN auth_user/.test(sql)) {
      return { rows: w.email === null ? [] : [{ email: w.email ?? 'maryam@example.com' }] };
    }
    return { rows: [] };
  });
}

const callsMatching = (re: RegExp) => mockQuery.mock.calls.filter(([sql]) => re.test(sql));
const insertParams = () => callsMatching(/INSERT INTO notification_log/)[0][1] as unknown[];
const statusUpdate = () => callsMatching(/UPDATE notification_log SET status/)[0][1] as unknown[];

async function counter(category: string, channel: string, outcome: string): Promise<number> {
  const metric = (await registry.getMetricsAsJSON()).find((m) => m.name === 'goals_notifications_total');
  const hit = (metric?.values as Array<{ value: number; labels: Record<string, string> }> | undefined)?.find(
    (v) => v.labels.category === category && v.labels.channel === channel && v.labels.outcome === outcome,
  );
  return hit?.value ?? 0;
}

beforeEach(() => {
  mockQuery.mockReset();
  mockSendPush.mockReset().mockResolvedValue({ sent: 1, failed: 0 });
  mockSendEmail.mockReset().mockResolvedValue(undefined);
  registry.resetMetrics();
});

describe('inQuietHours', () => {
  it('handles a window inside one day', () => {
    expect(inQuietHours(13, 12, 14)).toBe(true);
    expect(inQuietHours(14, 12, 14)).toBe(false);
  });

  it('handles a window that wraps midnight', () => {
    expect(inQuietHours(22, 22, 7)).toBe(true);
    expect(inQuietHours(3, 22, 7)).toBe(true);
    expect(inQuietHours(7, 22, 7)).toBe(false);
    expect(inQuietHours(21, 22, 7)).toBe(false);
  });

  it('treats equal start and end as no quiet hours', () => {
    expect(inQuietHours(5, 5, 5)).toBe(false);
  });
});

describe('deliver: preferences', () => {
  it('sends a push the member has on, claiming the key first and recording the result', async () => {
    world();
    await expect(deliver('u1', pace, NOW)).resolves.toEqual({ outcome: 'sent', nid: 'nid-1' });

    expect(insertParams()).toEqual([
      'u1', 'pace_checkin', 'pace', 'push', pace.goalId, null, '2026-12-06', 'pace_checkin:2026-12-06',
      'sent', null,
      JSON.stringify({ title: pace.title, body: pace.body, url: pace.url, tag: 'pace', actions: pace.actions }),
      NOW,
    ]);
    expect(mockSendPush).toHaveBeenCalledWith('u1', {
      title: pace.title,
      body: pace.body,
      url: pace.url,
      tag: 'pace',
      actions: pace.actions,
      nid: 'nid-1',
    });
    expect(statusUpdate()).toEqual(['nid-1', 'sent', true, NOW]);
    await expect(counter('pace', 'push', 'sent')).resolves.toBe(1);
  });

  it('records nothing when the member turned the channel off for the category', async () => {
    world({ member: { notification_channels: { pace: { push: false } } } });
    await expect(deliver('u1', pace, NOW)).resolves.toEqual({ outcome: 'skipped_pref' });
    expect(callsMatching(/INSERT/)).toHaveLength(0);
    expect(mockSendPush).not.toHaveBeenCalled();
    await expect(counter('pace', 'push', 'skipped_pref')).resolves.toBe(1);
  });

  it('skips pace messages while reminders are paused or push reminders are off', async () => {
    world({ member: { reminders_paused_at: new Date('2026-12-01T00:00:00Z') } });
    await expect(deliver('u1', pace, NOW)).resolves.toEqual({ outcome: 'skipped_pref' });
    world({ member: { push_reminders_enabled: false } });
    await expect(deliver('u1', pace, NOW)).resolves.toEqual({ outcome: 'skipped_pref' });
    expect(mockSendPush).not.toHaveBeenCalled();
  });

  it('does not let paused reminders or the old reminder switch stop other categories', async () => {
    world({ member: { reminders_paused_at: new Date('2026-12-01T00:00:00Z'), push_reminders_enabled: false } });
    const like: Message = { ...pace, kind: 'like', dedupeKey: 'like:g1:u2:2026-12-06' };
    await expect(deliver('u1', like, NOW)).resolves.toMatchObject({ outcome: 'sent' });
  });

  it('never lets a member turn off group events', async () => {
    world({ member: { notification_channels: { group: { push: false } } } });
    const join: Message = { ...pace, kind: 'join_request', dedupeKey: 'join_request:r1' };
    await expect(deliver('u1', join, NOW)).resolves.toMatchObject({ outcome: 'sent' });
  });

  it('answers no_target for a member that does not exist', async () => {
    world({ member: null });
    await expect(deliver('ghost', pace, NOW)).resolves.toEqual({ outcome: 'no_target' });
  });
});

describe('deliver: quiet hours', () => {
  it('queues a push in a window that wraps midnight, until quiet hours end on the member clock', async () => {
    world();
    const late = new Date('2026-12-06T23:30:00Z'); // 23:30 in UTC: inside 22 -> 7
    await expect(deliver('u1', pace, late)).resolves.toEqual({ outcome: 'queued', nid: 'nid-1' });
    const params = insertParams();
    expect(params[8]).toBe('queued');
    expect(params[9]).toEqual(new Date('2026-12-07T07:00:00Z'));
    expect(mockSendPush).not.toHaveBeenCalled();
    await expect(counter('pace', 'push', 'queued')).resolves.toBe(1);
  });

  it('uses the member time zone, not the group clock', async () => {
    // 15:00 UTC is 00:00 the next day in Tokyo: quiet there, awake in UTC
    world({ member: { timezone: 'Asia/Tokyo' } });
    await expect(deliver('u1', pace, NOW)).resolves.toMatchObject({ outcome: 'queued' });
    expect(insertParams()[9]).toEqual(new Date('2026-12-06T22:00:00Z')); // 07:00 on the 7th in Tokyo
  });

  it('also works for a window inside one day', async () => {
    world({ member: { quiet_start: 14, quiet_end: 16 } });
    await expect(deliver('u1', pace, NOW)).resolves.toMatchObject({ outcome: 'queued' });
    expect(insertParams()[9]).toEqual(new Date('2026-12-06T16:00:00Z'));
  });

  it('never holds an email back in quiet hours', async () => {
    world();
    const late = new Date('2026-12-06T23:30:00Z');
    const email: Message = {
      ...pace,
      kind: 'planning_email',
      channel: 'email',
      dedupeKey: 'planning:2026-12:email',
      email: { subject: 'Plan December', html: '<p>Hi</p>', text: 'Hi' },
    };
    await expect(deliver('u1', email, late)).resolves.toMatchObject({ outcome: 'sent' });
  });

  it('answers duplicate when the queued key was already used', async () => {
    world({ claimed: false });
    await expect(deliver('u1', pace, new Date('2026-12-06T23:30:00Z'))).resolves.toEqual({ outcome: 'duplicate' });
  });
});

describe('deliver: daily cap', () => {
  it('records a skipped row once the member is at their cap', async () => {
    world({ sentToday: 2 });
    await expect(deliver('u1', pace, NOW)).resolves.toEqual({ outcome: 'skipped_cap', nid: 'nid-1' });
    expect(insertParams()[8]).toBe('skipped');
    expect(mockSendPush).not.toHaveBeenCalled();
    await expect(counter('pace', 'push', 'skipped_cap')).resolves.toBe(1);
  });

  it('sends while under the cap', async () => {
    world({ sentToday: 1 });
    await expect(deliver('u1', pace, NOW)).resolves.toMatchObject({ outcome: 'sent' });
  });

  it('counts the day on the member clock', async () => {
    world({ member: { timezone: 'America/Los_Angeles' } });
    await deliver('u1', pace, NOW);
    const count = callsMatching(/COUNT\(\*\)/)[0][1];
    expect(count).toEqual(['u1', 'America/Los_Angeles', '2026-12-06']);
  });

  it('lets group events bypass the cap, and does not count email against it', async () => {
    world({ sentToday: 5 });
    const join: Message = { ...pace, kind: 'join_request', dedupeKey: 'join_request:r1' };
    await expect(deliver('u1', join, NOW)).resolves.toMatchObject({ outcome: 'sent' });
    expect(callsMatching(/COUNT\(\*\)/)).toHaveLength(0);

    const email: Message = {
      ...pace,
      kind: 'weekly_recap',
      channel: 'email',
      dedupeKey: 'weekly_recap:2026-12-06',
      email: { subject: 'Your week', html: '<p>Hi</p>', text: 'Hi' },
    };
    world({ sentToday: 5, member: { notification_channels: { recap: { email: true } } } });
    await expect(deliver('u1', email, NOW)).resolves.toMatchObject({ outcome: 'sent' });
    expect(callsMatching(/COUNT\(\*\)/)).toHaveLength(0);
  });

  it('counts likes and nudges toward the cap', async () => {
    world({ sentToday: 2 });
    const like: Message = { ...pace, kind: 'like', dedupeKey: 'like:g1:u2:2026-12-06' };
    await expect(deliver('u1', like, NOW)).resolves.toMatchObject({ outcome: 'skipped_cap' });
  });
});

describe('deliver: dedupe', () => {
  it('answers duplicate and sends nothing when the key was already claimed', async () => {
    world({ claimed: false });
    await expect(deliver('u1', pace, NOW)).resolves.toEqual({ outcome: 'duplicate' });
    expect(mockSendPush).not.toHaveBeenCalled();
    expect(callsMatching(/UPDATE notification_log/)).toHaveLength(0);
    await expect(counter('pace', 'push', 'duplicate')).resolves.toBe(1);
  });
});

describe('deliver: push result', () => {
  it('marks the row skipped and answers no_target when the member has no devices', async () => {
    world();
    mockSendPush.mockResolvedValue({ sent: 0, failed: 0 });
    await expect(deliver('u1', pace, NOW)).resolves.toEqual({ outcome: 'no_target', nid: 'nid-1' });
    expect(statusUpdate()).toEqual(['nid-1', 'skipped', false, NOW]);
  });

  it('marks the row failed when every device failed', async () => {
    world();
    mockSendPush.mockResolvedValue({ sent: 0, failed: 2 });
    await expect(deliver('u1', pace, NOW)).resolves.toEqual({ outcome: 'failed', nid: 'nid-1' });
    expect(statusUpdate()).toEqual(['nid-1', 'failed', false, NOW]);
  });

  it('counts a send that threw as failed instead of throwing', async () => {
    world();
    mockSendPush.mockRejectedValue(new Error('boom'));
    await expect(deliver('u1', pace, NOW)).resolves.toEqual({ outcome: 'failed', nid: 'nid-1' });
  });
});

describe('deliver: email', () => {
  const email: Message = {
    kind: 'planning_email',
    channel: 'email',
    dedupeKey: 'planning:2026-12:email',
    sentFor: '2026-12-06',
    title: 'Plan December',
    body: '',
    url: '/',
    email: { subject: 'Plan December', html: '<p>Hi</p>', text: 'Hi' },
  };

  it('sends to the address on the login', async () => {
    world({ email: 'maryam@example.com' });
    await expect(deliver('u1', email, NOW)).resolves.toEqual({ outcome: 'sent', nid: 'nid-1' });
    expect(mockSendEmail).toHaveBeenCalledWith({
      to: 'maryam@example.com',
      subject: 'Plan December',
      html: '<p>Hi</p>',
      text: 'Hi',
    });
    expect(insertParams()[3]).toBe('email');
    expect(insertParams()[10]).toBeNull(); // no push payload for an email
    expect(mockSendPush).not.toHaveBeenCalled();
    await expect(counter('planning', 'email', 'sent')).resolves.toBe(1);
  });

  it('answers no_target when there is no address', async () => {
    world({ email: null });
    await expect(deliver('u1', email, NOW)).resolves.toEqual({ outcome: 'no_target', nid: 'nid-1' });
    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(statusUpdate()).toEqual(['nid-1', 'skipped', false, NOW]);
  });

  it('skips email the member switched off', async () => {
    world({ member: { notification_channels: { planning: { email: false } } } });
    await expect(deliver('u1', email, NOW)).resolves.toEqual({ outcome: 'skipped_pref' });
  });
});

describe('flushQueue', () => {
  const queued = (over: Record<string, unknown> = {}) => ({
    id: 'q1',
    user_id: 'u1',
    channel: 'push',
    category: 'pace',
    dedupe_key: 'pace_checkin:2026-12-06',
    payload: { title: 'T', body: 'B', url: '/x' },
    ...over,
  });

  function flushWorld(rows: unknown[], w: World = {}) {
    mockQuery.mockImplementation(async (sql: string) => {
      if (/SET deliver_after = NULL/.test(sql)) return { rows };
      if (/FROM users WHERE id = \$1/.test(sql)) return { rows: [{ ...member, ...w.member }] };
      if (/COUNT\(\*\)/.test(sql)) return { rows: [{ n: w.sentToday ?? 0 }] };
      return { rows: [] };
    });
  }

  it('claims the due rows and sends each with its row id as the nid', async () => {
    flushWorld([queued()]);
    await expect(flushQueue(NOW)).resolves.toEqual({ sent: 1, failed: 0, skipped: 0 });
    expect(mockSendPush).toHaveBeenCalledWith('u1', { title: 'T', body: 'B', url: '/x', nid: 'q1' });
    expect(statusUpdate()).toEqual(['q1', 'sent', true, NOW]);
    expect(callsMatching(/SET deliver_after = NULL/)[0][1]).toEqual([NOW]);
  });

  it('moves a failed send to failed and a device-less one to skipped', async () => {
    flushWorld([queued({ id: 'q1' }), queued({ id: 'q2' })]);
    mockSendPush.mockResolvedValueOnce({ sent: 0, failed: 1 }).mockResolvedValueOnce({ sent: 0, failed: 0 });
    await expect(flushQueue(NOW)).resolves.toEqual({ sent: 0, failed: 1, skipped: 1 });
  });

  it('skips a row whose category the member has since turned off', async () => {
    flushWorld([queued()], { member: { notification_channels: { pace: { push: false } } } });
    await expect(flushQueue(NOW)).resolves.toEqual({ sent: 0, failed: 0, skipped: 1 });
    expect(mockSendPush).not.toHaveBeenCalled();
  });

  it('skips a row once the member reached the daily limit, but not a snooze', async () => {
    flushWorld([queued(), queued({ id: 'q2', dedupe_key: 'pace_checkin:2026-12-06:snooze' })], { sentToday: 2 });
    await expect(flushQueue(NOW)).resolves.toEqual({ sent: 1, failed: 0, skipped: 1 });
    expect(mockSendPush).toHaveBeenCalledTimes(1);
    expect(mockSendPush.mock.calls[0][1].nid).toBe('q2');
  });

  it('does nothing when no row is due', async () => {
    flushWorld([]);
    await expect(flushQueue(NOW)).resolves.toEqual({ sent: 0, failed: 0, skipped: 0 });
  });
});
