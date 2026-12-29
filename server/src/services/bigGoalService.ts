/*
 * Big goals: what a member works toward that is not logged itself. Its smaller goals are ordinary
 * goals pointing at it with `big_goal_id`, always of the same owner; nothing about pace, averages,
 * streaks or reminders reads this table.
 */
import type { PoolClient } from 'pg';
import { pool } from '../db/pool';
import { isUuid } from './accessService';
import type { BigGoal, MemberContext } from '../types';

type Queryable = Pick<PoolClient, 'query'>;

/** How many big goals one person can have that are not achieved yet. */
export const MAX_OPEN_BIG_GOALS = 20;

const COLUMNS = `b.id, b.user_id, b.title, b.note, b.target_date::text AS target_date,
  b.achieved_on::text AS achieved_on, b.created_at, b.updated_at`;

/** With `activeOnly` (someone else is reading) goals waiting for approval or refused do not count. */
const goalCountSql = (activeOnly: boolean): string =>
  `(SELECT COUNT(*)::int FROM goals g WHERE g.big_goal_id = b.id${
    activeOnly ? " AND g.status = 'active'" : ''
  }) AS goal_count`;

/** One member's big goals, oldest first. */
export async function listBigGoals(userId: string, activeOnly: boolean): Promise<BigGoal[]> {
  const { rows } = await pool.query<BigGoal>(
    `SELECT ${COLUMNS}, ${goalCountSql(activeOnly)} FROM big_goals b WHERE b.user_id = $1 ORDER BY b.created_at, b.id`,
    [userId],
  );
  return rows;
}

/** A big goal of anyone in the member's group, else null. */
export async function findBigGoal(
  member: MemberContext,
  id: string,
  db: Queryable = pool,
): Promise<BigGoal | null> {
  if (!isUuid(id)) return null;
  const { rows } = await db.query<BigGoal & { own_count: number; active_count: number }>(
    `SELECT ${COLUMNS},
            (SELECT COUNT(*)::int FROM goals g WHERE g.big_goal_id = b.id) AS own_count,
            (SELECT COUNT(*)::int FROM goals g WHERE g.big_goal_id = b.id AND g.status = 'active') AS active_count
     FROM big_goals b JOIN users u ON u.id = b.user_id
     WHERE b.id = $1 AND u.group_id = $2`,
    [id, member.group_id],
  );
  if (rows.length === 0) return null;
  const { own_count, active_count, ...bigGoal } = rows[0];
  return { ...bigGoal, goal_count: bigGoal.user_id === member.id ? own_count : active_count };
}

/** Is `id` one of `userId`'s own big goals? A goal may only point at one of those. */
export async function ownsBigGoal(db: Queryable, userId: string, id: string): Promise<boolean> {
  const { rows } = await db.query('SELECT 1 FROM big_goals WHERE id = $1 AND user_id = $2', [id, userId]);
  return rows.length > 0;
}

/**
 * Whether the member already has the most open big goals allowed. Locks the member's row, so two
 * requests at once cannot both pass; call it inside the transaction that adds one.
 */
export async function atBigGoalLimit(client: Queryable, userId: string): Promise<boolean> {
  await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [userId]);
  const { rows } = await client.query<{ n: number }>(
    'SELECT COUNT(*)::int AS n FROM big_goals WHERE user_id = $1 AND achieved_on IS NULL',
    [userId],
  );
  return rows[0].n >= MAX_OPEN_BIG_GOALS;
}

export interface BigGoalFields {
  title?: string;
  note?: string | null;
  target_date?: string | null;
  achieved_on?: string | null;
}

export async function insertBigGoal(
  client: Queryable,
  userId: string,
  fields: BigGoalFields & { title: string },
): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    'INSERT INTO big_goals (user_id, title, note, target_date) VALUES ($1, $2, $3, $4) RETURNING id',
    [userId, fields.title, fields.note || null, fields.target_date ?? null],
  );
  return rows[0].id;
}

/** Changes the fields that are present on the member's own big goal. */
export async function updateBigGoal(
  client: Queryable,
  userId: string,
  id: string,
  fields: BigGoalFields,
): Promise<void> {
  const changes = Object.entries({
    title: fields.title,
    note: fields.note === undefined ? undefined : fields.note || null,
    target_date: fields.target_date,
    achieved_on: fields.achieved_on,
  }).filter(([, value]) => value !== undefined);
  const set = changes.map(([column], i) => `${column} = $${i + 3}`).join(', ');
  await client.query(`UPDATE big_goals SET ${set}, updated_at = NOW() WHERE id = $1 AND user_id = $2`, [
    id,
    userId,
    ...changes.map(([, value]) => value),
  ]);
}

/** False when it is not the member's own. Its smaller goals stay. */
export async function deleteBigGoal(userId: string, id: string): Promise<boolean> {
  if (!isUuid(id)) return false;
  const { rows } = await pool.query('DELETE FROM big_goals WHERE id = $1 AND user_id = $2 RETURNING id', [id, userId]);
  return rows.length > 0;
}
