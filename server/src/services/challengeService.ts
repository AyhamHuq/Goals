import { pool } from '../db/pool';
import { deliver, eventMessage } from './notifications/dispatcher';
import { addDays, appToday, daysBetween } from './appClock';
import { adminIdsOf } from './groupAdmins';
import { averageByUser, groupGoalProgress } from './progressSnapshot';
import { isUuid } from './accessService';
import { logger } from '../logger';

const log = logger.child({ module: 'challenge' });

export interface Challenge {
  id: string;
  group_id: string;
  start_date: string;
  end_date: string;
  status: 'active' | 'judging' | 'completed' | 'cancelled';
  winner_id: string | null;
  awarded_at: string | null;
  gift_card_name: string | null;
  gift_card_amount: string | null;
  leader_id: string | null;
  leader_name: string | null;
  /** Who picked the current leader and when; null before the leader was ever set (or for old challenges) */
  leader_set_by_name: string | null;
  leader_set_at: string | null;
  created_at: string;
}

export interface ActiveChallenge extends Challenge {
  days_remaining: number;
  total_days: number;
}

export interface StandingGoal {
  id: string;
  title: string;
  target_value: number;
  unit: string;
  percentage: number;
}

export interface Standing {
  user_id: string;
  display_name: string;
  avatar_color: string;
  days_closed: number;
  days_so_far: number;
  goals: StandingGoal[];
  /** Average progress across their goals (0-100); 0 when they have none */
  progress: number;
  is_leader: boolean;
}

export type Outcome = { status: 'ok' } | { status: 'not_found' | 'bad_status' | 'invalid_user' };

/** YYYY-MM-DD from a DATE column (pg returns a Date object) or a string */
function dateStr(value: unknown): string {
  if (typeof value === 'string') return value.slice(0, 10);
  const d = value as Date;
  // pg builds DATE values at local midnight: read them with local getters
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function normalize(row: Record<string, unknown>): Challenge {
  return {
    ...(row as unknown as Challenge),
    start_date: dateStr(row.start_date),
    end_date: dateStr(row.end_date),
    leader_set_by_name: (row.leader_set_by_name as string | null) ?? null,
    leader_set_at: row.leader_set_at ? new Date(row.leader_set_at as string).toISOString() : null,
  };
}

const WITH_SETTER = `SELECT gc.*, setter.display_name AS leader_set_by_name
     FROM gift_card_challenges gc
     LEFT JOIN users setter ON setter.id = gc.leader_set_by`;

export type CreateOutcome = { status: 'ok'; challenge: Challenge } | { status: 'exists' };

export async function createChallenge(
  groupId: string,
  durationDays: number,
  giftCardName?: string,
  giftCardAmount?: string,
  createdBy?: string,
): Promise<CreateOutcome> {
  const existing = await pool.query(
    `SELECT id FROM gift_card_challenges
     WHERE group_id = $1 AND status IN ('active', 'judging')
     LIMIT 1`,
    [groupId],
  );
  if (existing.rows.length > 0) return { status: 'exists' };

  const startDate = appToday();
  const endDate = addDays(startDate, durationDays - 1);

  const result = await pool.query(
    `INSERT INTO gift_card_challenges (group_id, start_date, end_date, gift_card_name, gift_card_amount, created_by)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING *`,
    [groupId, startDate, endDate, giftCardName || null, giftCardAmount || null, createdBy ?? null],
  );
  const challenge = normalize(result.rows[0]);

  const usersResult = await pool.query('SELECT id FROM users WHERE group_id = $1', [groupId]);
  const prize = giftCardName
    ? `a ${giftCardAmount ? `$${giftCardAmount} ` : ''}${giftCardName} gift card`
    : 'a gift card';
  for (const user of usersResult.rows) {
    deliver(
      user.id,
      eventMessage(
        'challenge_started',
        `challenge_started:${challenge.id}`,
        'Gift Card Challenge Started!',
        `A new challenge has started! Log every day for the next ${durationDays} days for a chance to win ${prize}.`,
      ),
    ).catch((err) => log.error({ err, userId: user.id }, 'notification failed'));
  }

  return { status: 'ok', challenge };
}

export async function getActiveChallenge(groupId: string): Promise<ActiveChallenge | null> {
  const result = await pool.query(
    `${WITH_SETTER}
     WHERE gc.group_id = $1 AND gc.status IN ('active', 'judging')
     ORDER BY gc.created_at DESC
     LIMIT 1`,
    [groupId],
  );
  if (result.rows.length === 0) return null;

  const challenge = normalize(result.rows[0]);
  const today = appToday();
  return {
    ...challenge,
    days_remaining: Math.max(0, daysBetween(today, challenge.end_date)),
    total_days: daysBetween(challenge.start_date, challenge.end_date) + 1,
  };
}

/** A challenge of this group, or null (also for a malformed id). */
export async function getGroupChallenge(groupId: string, challengeId: string): Promise<Challenge | null> {
  if (!isUuid(challengeId)) return null;
  const { rows } = await pool.query(`${WITH_SETTER} WHERE gc.id = $1 AND gc.group_id = $2`, [challengeId, groupId]);
  return rows.length ? normalize(rows[0]) : null;
}

/** Everyone in the group with how they are doing in the challenge so far. */
export async function getChallengeStandings(challenge: Challenge): Promise<Standing[]> {
  const today = appToday();
  const upTo = challenge.end_date < today ? challenge.end_date : today;
  const daysSoFar = Math.max(0, daysBetween(challenge.start_date, upTo) + 1);

  const [members, closed, goals] = await Promise.all([
    pool.query(
      'SELECT id, display_name, avatar_color FROM users WHERE group_id = $1 ORDER BY sort_order ASC, display_name ASC',
      [challenge.group_id],
    ),
    pool.query(
      `SELECT dc.user_id, COUNT(*)::int AS n
       FROM daily_completions dc JOIN users u ON u.id = dc.user_id
       WHERE u.group_id = $1 AND dc.completed_date BETWEEN $2 AND $3
       GROUP BY dc.user_id`,
      [challenge.group_id, challenge.start_date, upTo],
    ),
    groupGoalProgress(challenge.group_id, upTo.slice(0, 7), upTo),
  ]);

  const closedBy = new Map<string, number>(closed.rows.map((r) => [r.user_id, r.n]));
  const average = averageByUser(goals);

  const standings: Standing[] = members.rows.map((m) => ({
    user_id: m.id,
    display_name: m.display_name,
    avatar_color: m.avatar_color,
    days_closed: closedBy.get(m.id) ?? 0,
    days_so_far: daysSoFar,
    goals: goals
      .filter((g) => g.user_id === m.id)
      .map((g) => ({ id: g.goal_id, title: g.title, target_value: g.target_value, unit: g.unit, percentage: g.percentage })),
    progress: average.get(m.id) ?? 0,
    is_leader: challenge.leader_id === m.id,
  }));
  // Most consistent first; the admin's call is the leader, these numbers only help
  return standings.sort((a, b) => b.days_closed - a.days_closed || b.progress - a.progress);
}

/** The leader is the admin's call: weigh consistency, goal difficulty and progress. */
export async function setLeader(
  groupId: string,
  challengeId: string,
  leaderId: string,
  actorId: string,
): Promise<Outcome> {
  const challenge = await getGroupChallenge(groupId, challengeId);
  if (!challenge) return { status: 'not_found' };
  if (challenge.status !== 'active') return { status: 'bad_status' };
  if (!isUuid(leaderId)) return { status: 'invalid_user' };

  const leader = await pool.query('SELECT display_name FROM users WHERE id = $1 AND group_id = $2', [
    leaderId,
    groupId,
  ]);
  if (leader.rows.length === 0) return { status: 'invalid_user' };

  // One statement, so the challenge and its change log can't disagree
  await pool.query(
    `WITH upd AS (
       UPDATE gift_card_challenges
       SET leader_id = $2, leader_name = $3, leader_set_by = $4, leader_set_at = NOW()
       WHERE id = $1 RETURNING id
     )
     INSERT INTO challenge_leader_changes (challenge_id, leader_id, leader_name, set_by)
     SELECT id, $2, $3, $4 FROM upd`,
    [challengeId, leaderId, leader.rows[0].display_name, actorId],
  );
  return { status: 'ok' };
}

/** Confirms the winner of a challenge that has ended. */
export async function pickWinner(
  groupId: string,
  challengeId: string,
  winnerId: string,
  actorId: string,
): Promise<Outcome> {
  const challenge = await getGroupChallenge(groupId, challengeId);
  if (!challenge) return { status: 'not_found' };
  if (challenge.status !== 'judging') return { status: 'bad_status' };
  if (!isUuid(winnerId)) return { status: 'invalid_user' };

  const winner = await pool.query('SELECT display_name FROM users WHERE id = $1 AND group_id = $2', [
    winnerId,
    groupId,
  ]);
  if (winner.rows.length === 0) return { status: 'invalid_user' };

  await pool.query(
    `UPDATE gift_card_challenges
     SET winner_id = $2, awarded_at = NOW(), awarded_by = $3, status = 'completed'
     WHERE id = $1`,
    [challengeId, winnerId, actorId],
  );

  const winnerName: string = winner.rows[0].display_name;
  deliver(
    winnerId,
    eventMessage(
      'challenge_winner',
      `challenge_winner:${challengeId}`,
      'Congratulations! You Won!',
      "You won the gift card challenge! You'll receive your gift card soon.",
    ),
  ).catch((err) => log.error({ err, userId: winnerId }, 'notification failed'));

  // The other admins of the group know who to send the gift card to
  const [actor, admins] = await Promise.all([
    pool.query('SELECT display_name FROM users WHERE id = $1', [actorId]),
    adminIdsOf(pool, groupId, actorId),
  ]);
  const by = actor.rows[0]?.display_name ?? 'An admin';
  for (const id of admins) {
    deliver(
      id,
      eventMessage(
        'challenge_winner',
        `challenge_winner:${challengeId}:admin`,
        'Challenge Winner Selected',
        `${by} picked ${winnerName} as the winner. Don't forget to send the gift card!`,
      ),
    ).catch((err) => log.error({ err, userId: id }, 'notification failed'));
  }
  return { status: 'ok' };
}

export async function cancelChallenge(groupId: string, challengeId: string): Promise<Outcome> {
  const challenge = await getGroupChallenge(groupId, challengeId);
  if (!challenge) return { status: 'not_found' };
  if (challenge.status === 'completed' || challenge.status === 'cancelled') return { status: 'bad_status' };
  await pool.query("UPDATE gift_card_challenges SET status = 'cancelled' WHERE id = $1", [challengeId]);
  return { status: 'ok' };
}

/** Moves challenges past their end date to judging and tells each group's admins. */
export async function transitionExpiredChallenges(): Promise<void> {
  const result = await pool.query(
    `UPDATE gift_card_challenges
     SET status = 'judging'
     WHERE status = 'active' AND end_date < $1
     RETURNING id, group_id`,
    [appToday()],
  );
  for (const row of result.rows) {
    const admins = await adminIdsOf(pool, row.group_id);
    for (const id of admins) {
      deliver(
        id,
        eventMessage(
          'challenge_judging',
          `challenge_judging:${row.id}`,
          'Challenge Ended!',
          'The gift card challenge has ended! Time to review the standings and pick a winner.',
        ),
      ).catch((err) => log.error({ err, userId: id }, 'notification failed'));
    }
  }
}

export interface ChallengeHistoryItem {
  id: string;
  start_date: string;
  end_date: string;
  status: Challenge['status'];
  gift_card_name: string | null;
  gift_card_amount: string | null;
  players: number;
  winner_id: string | null;
  winner_name: string | null;
  awarded_at: string | null;
}

/** Finished challenges, newest first. "players" = members who had joined by the end date. */
export async function getChallengeHistory(groupId: string): Promise<ChallengeHistoryItem[]> {
  const { rows } = await pool.query(
    `SELECT gc.id, gc.start_date, gc.end_date, gc.status, gc.gift_card_name, gc.gift_card_amount,
            gc.winner_id, gc.awarded_at, w.display_name AS winner_name,
            (SELECT COUNT(*)::int FROM users u
             WHERE u.group_id = gc.group_id AND u.created_at < gc.end_date + 1) AS players
     FROM gift_card_challenges gc
     LEFT JOIN users w ON w.id = gc.winner_id
     WHERE gc.group_id = $1 AND gc.status IN ('completed', 'cancelled')
     ORDER BY gc.created_at DESC`,
    [groupId],
  );
  return rows.map((r) => ({
    ...r,
    start_date: dateStr(r.start_date),
    end_date: dateStr(r.end_date),
    awarded_at: r.awarded_at ? new Date(r.awarded_at).toISOString() : null,
  }));
}

/** Whether the challenge is waiting on the admin: judging, or running for 3+ days with no leader. */
export function needsAdmin(challenge: Challenge | null, today: string = appToday()): 'judging' | 'no_leader' | null {
  if (!challenge) return null;
  if (challenge.status === 'judging') return 'judging';
  if (challenge.status === 'active' && !challenge.leader_id && challenge.start_date <= addDays(today, -3)) {
    return 'no_leader';
  }
  return null;
}
