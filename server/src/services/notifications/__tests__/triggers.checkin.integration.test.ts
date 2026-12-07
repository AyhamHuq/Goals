/*
 * The daily check-in triggers (pace check-in, streak at risk, nightly usual hour) against real
 * Postgres: the back-off and group-settings SQL, the real facts they read, and the per-member usual
 * hour agreeing with computeUsualLogHours.
 */
jest.mock('../../../db/pool', () => {
  const { createTestPool } = jest.requireActual('../../../test/db');
  return { pool: createTestPool() };
});

import { pool } from '../../../db/pool';
import { runMigrations } from '../../../db/migrate';
import { cleanTestDb, teardownTestDb } from '../../../test/db';
import { appHour, appToday } from '../../appClock';
import { computeUsualLogHours } from '../usualHour';
import { paceCheckin } from '../triggers/paceCheckin';
import { resetCloseoutSettingsCache, streakAtRisk } from '../triggers/streakAtRisk';
import { usualHourNightly } from '../triggers/usualHourNightly';
import type { PlannerUser } from '../types';

// 13:00Z on 2026-12-17: 08:00 in New York (the group's clock), 18:30 in Kolkata
const NOW = new Date('2026-12-17T13:00:00Z');
// 02:00Z on the 18th: 21:00 on the 17th in New York
const NY_21 = new Date('2026-12-18T02:00:00Z');

let groupId: string;

function planner(id: string, now: Date, timezone: string, over: Partial<PlannerUser> = {}): PlannerUser {
  return {
    id,
    groupId,
    displayName: 'Omar',
    timezone,
    localDate: appToday(now, timezone),
    localHour: appHour(now, timezone),
    smartTiming: true,
    usualLogHour: null,
    reminderHour: 8,
    pushRemindersEnabled: true,
    remindersPausedAt: null,
    createdAt: new Date('2026-11-01T00:00:00Z'),
    ...over,
  };
}

async function addMember(name: string, timezone: string | null = 'America/New_York') {
  const { rows } = await pool.query<{ id: string }>(
    'INSERT INTO users (group_id, display_name, timezone) VALUES ($1, $2, $3) RETURNING id',
    [groupId, name, timezone],
  );
  const goal = await pool.query<{ id: string }>(
    `INSERT INTO goals (user_id, period_key, title, target_value, unit, frequency_type)
     VALUES ($1, '2026-12', 'Read', 300, 'pages', 'total') RETURNING id`,
    [rows[0].id],
  );
  return { id: rows[0].id, goalId: goal.rows[0].id };
}

/** An entry for `loggedFor`, typed in at `createdAt`. */
async function logEntry(goalId: string, loggedFor: string, createdAt: string, value = 1) {
  await pool.query(
    'INSERT INTO progress_entries (goal_id, value, logged_for, created_at) VALUES ($1, $2, $3, $4::timestamptz)',
    [goalId, value, loggedFor, createdAt],
  );
}

async function logPush(userId: string, sentFor: string, opts: { opened?: boolean; key?: string; status?: string } = {}) {
  await pool.query(
    `INSERT INTO notification_log (user_id, notification_type, category, sent_for, dedupe_key, status, opened_at, sent_at)
     VALUES ($1, 'pace_checkin', 'pace', $2, $3, $4, $5, $2::date + TIME '08:00')`,
    [userId, sentFor, opts.key ?? `pace_checkin:${sentFor}`, opts.status ?? 'sent', opts.opened ? `${sentFor}T12:00:00Z` : null],
  );
}

beforeAll(async () => {
  await runMigrations();
});

beforeEach(async () => {
  resetCloseoutSettingsCache();
  await cleanTestDb(pool);
  groupId = (await pool.query<{ id: string }>("INSERT INTO groups (name) VALUES ('A') RETURNING id")).rows[0].id;
});

afterAll(async () => {
  await pool.query('TRUNCATE TABLE notification_log, daily_completions, likes, users, groups CASCADE');
  await cleanTestDb(pool);
  await teardownTestDb(pool);
});

describe('usualHourNightly', () => {
  const usualHourOf = async (id: string) =>
    (await pool.query<{ usual_log_hour: number | null }>('SELECT usual_log_hour FROM users WHERE id = $1', [id])).rows[0]
      .usual_log_hour;

  it('writes the same hour computeUsualLogHours would, for members in different zones', async () => {
    const kolkata = await addMember('Asha', 'Asia/Kolkata');
    const ny = await addMember('Omar', 'America/New_York');
    const bad = await addMember('Bad', 'Not/AZone');
    for (const m of [kolkata, ny, bad]) {
      for (const d of ['2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16']) {
        await logEntry(m.goalId, d, `${d}T13:00:00Z`);
      }
    }
    // A sixth entry at another hour must not win
    await logEntry(kolkata.goalId, '2026-12-11', '2026-12-11T03:00:00Z');

    const expected = await computeUsualLogHours(NOW);
    expect(expected.get(kolkata.id)).toBe(18); // 13:00Z + 5:30 = 18:30
    expect(expected.get(ny.id)).toBe(8);

    for (const [m, tz] of [[kolkata, 'Asia/Kolkata'], [ny, 'America/New_York'], [bad, 'America/New_York']] as const) {
      // Clear what computeUsualLogHours wrote, then let the nightly trigger learn it again
      await pool.query('UPDATE users SET usual_log_hour = NULL WHERE id = $1', [m.id]);
      expect(await usualHourNightly.build(planner(m.id, NOW, tz), NOW)).toEqual([]);
      expect(await usualHourOf(m.id)).toBe(expected.get(m.id));
    }
  });

  it('clears an old hour once the member has fewer than 5 entries, and is safe to repeat', async () => {
    const m = await addMember('Few', 'America/New_York');
    await pool.query('UPDATE users SET usual_log_hour = 9 WHERE id = $1', [m.id]);
    await logEntry(m.goalId, '2026-12-16', '2026-12-16T13:00:00Z');
    await usualHourNightly.build(planner(m.id, NOW, 'America/New_York'), NOW);
    await usualHourNightly.build(planner(m.id, NOW, 'America/New_York'), NOW);
    expect(await usualHourOf(m.id)).toBeNull();
  });
});

describe('paceCheckin back-off (real notification_log)', () => {
  const dates = ['2026-12-16', '2026-12-14', '2026-12-12', '2026-12-10', '2026-12-08'];

  it('checks in a member who has goals and has not logged yet', async () => {
    const m = await addMember('Layla');
    const [msg] = await paceCheckin.build(planner(m.id, NOW, 'America/New_York'), NOW);
    expect(msg).toMatchObject({ kind: 'pace_checkin', dedupeKey: 'pace_checkin:2026-12-17', goalId: m.goalId });
  });

  it('skips today after five unopened check-ins when yesterday had one, and resumes the day after', async () => {
    const m = await addMember('Layla');
    for (const d of dates) await logPush(m.id, d);
    expect(await paceCheckin.build(planner(m.id, NOW, 'America/New_York'), NOW)).toEqual([]);

    // The 18th is a day after a skipped day
    const next = new Date('2026-12-18T13:00:00Z');
    expect(await paceCheckin.build(planner(m.id, next, 'America/New_York'), next)).toHaveLength(1);
  });

  it('does not back off once any of the last five was opened', async () => {
    const m = await addMember('Layla');
    for (const d of dates) await logPush(m.id, d, { opened: d === '2026-12-12' });
    expect(await paceCheckin.build(planner(m.id, NOW, 'America/New_York'), NOW)).toHaveLength(1);
  });

  it('counts only sent check-ins, not queued rows or snoozed copies', async () => {
    const m = await addMember('Layla');
    for (const d of dates) await logPush(m.id, d);
    await logPush(m.id, '2026-12-16', { key: 'pace_checkin:2026-12-16:snooze' });
    await logPush(m.id, '2026-12-15', { status: 'queued' });
    // The five real rows are still the five most recent, so the back-off holds
    expect(await paceCheckin.build(planner(m.id, NOW, 'America/New_York'), NOW)).toEqual([]);
  });

  it("only looks at this member's own history", async () => {
    const m = await addMember('Layla');
    const other = await addMember('Adam');
    for (const d of dates) await logPush(other.id, d);
    expect(await paceCheckin.build(planner(m.id, NOW, 'America/New_York'), NOW)).toHaveLength(1);
  });

  it('sends nothing once the member logged today on their own clock', async () => {
    const m = await addMember('Layla');
    await logEntry(m.goalId, '2026-12-17', '2026-12-17T12:00:00Z'); // 07:00 in New York on the 17th
    expect(await paceCheckin.build(planner(m.id, NOW, 'America/New_York'), NOW)).toEqual([]);
  });

  it('leaves a lapsing member to the lapse journey', async () => {
    const m = await addMember('Layla');
    await logEntry(m.goalId, '2026-12-13', '2026-12-13T12:00:00Z'); // 4 quiet days
    expect(await paceCheckin.build(planner(m.id, NOW, 'America/New_York'), NOW)).toEqual([]);
  });
});

describe('streakAtRisk (real group settings and streak)', () => {
  async function streakMember() {
    const m = await addMember('Layla');
    // Three days in a row, ending yesterday on the group's clock
    for (const d of ['2026-12-14', '2026-12-15', '2026-12-16']) await logEntry(m.goalId, d, `${d}T15:00:00Z`);
    return m;
  }
  const setGroup = (enabled: boolean, hour?: number) =>
    pool.query('UPDATE groups SET closeout_reminder_enabled = $1, closeout_hour = COALESCE($2::smallint, closeout_hour) WHERE id = $3', [
      enabled,
      hour ?? null,
      groupId,
    ]);

  it('is off until the group switches the reminder on', async () => {
    const m = await streakMember();
    expect(await streakAtRisk.build(planner(m.id, NY_21, 'America/New_York'), NY_21)).toEqual([]);
  });

  it('sends at the default 21:00 once the group turns it on', async () => {
    const m = await streakMember();
    await setGroup(true);
    const [msg] = await streakAtRisk.build(planner(m.id, NY_21, 'America/New_York'), NY_21);
    expect(msg).toMatchObject({ kind: 'streak_at_risk', dedupeKey: 'streak_at_risk:2026-12-17', sentFor: '2026-12-17' });
    expect(msg.title).toContain('3-day');
  });

  it("follows the group's own close-out hour", async () => {
    const m = await streakMember();
    await setGroup(true, 19);
    expect(await streakAtRisk.build(planner(m.id, NY_21, 'America/New_York'), NY_21)).toEqual([]);
    const seven = new Date('2026-12-18T00:00:00Z'); // 19:00 in New York
    expect(await streakAtRisk.build(planner(m.id, seven, 'America/New_York'), seven)).toHaveLength(1);
  });

  it('sends nothing once the member logged today, or with a streak under 3', async () => {
    const m = await streakMember();
    await setGroup(true);
    await logEntry(m.goalId, '2026-12-17', '2026-12-17T22:00:00Z'); // 17:00 in New York
    expect(await streakAtRisk.build(planner(m.id, NY_21, 'America/New_York'), NY_21)).toEqual([]);

    const young = await addMember('Adam');
    await logEntry(young.goalId, '2026-12-16', '2026-12-16T15:00:00Z');
    expect(await streakAtRisk.build(planner(young.id, NY_21, 'America/New_York'), NY_21)).toEqual([]);
  });
});
