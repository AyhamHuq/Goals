import { z } from 'zod';
import { pool } from '../db/pool';
import type { MemberContext, Season } from '../types';

/*
 * Read checks for data that belongs to someone else. Writes do not need these: they put
 * ownership into the SQL itself (`WHERE id = $1 AND user_id = $2`). All checks answer
 * "no" for malformed ids, so callers can answer 404 instead of surfacing a Postgres error.
 */

const uuid = z.guid();

export function isUuid(value: unknown): value is string {
  return uuid.safeParse(value).success;
}

/** Is `userId` a profile in the member's own group? (The member themself always is.) */
export async function userInMyGroup(member: MemberContext, userId: string): Promise<boolean> {
  if (userId === member.id) return true;
  if (!isUuid(userId)) return false;
  const { rows } = await pool.query('SELECT 1 FROM users WHERE id = $1 AND group_id = $2', [
    userId,
    member.group_id,
  ]);
  return rows.length > 0;
}

/** Does `goalId` belong to someone in the member's own group? */
export async function goalInMyGroup(member: MemberContext, goalId: string): Promise<boolean> {
  if (!isUuid(goalId)) return false;
  const { rows } = await pool.query(
    `SELECT 1 FROM goals g JOIN users u ON u.id = g.user_id
     WHERE g.id = $1 AND u.group_id = $2`,
    [goalId, member.group_id],
  );
  return rows.length > 0;
}

/** Is `categoryId` one of the member's own group's categories? */
export async function categoryInMyGroup(member: MemberContext, categoryId: string): Promise<boolean> {
  if (!isUuid(categoryId)) return false;
  const { rows } = await pool.query('SELECT 1 FROM categories WHERE id = $1 AND group_id = $2', [
    categoryId,
    member.group_id,
  ]);
  return rows.length > 0;
}

/** The season `seasonId` with its dates when it is one of the member's own group's, else null. */
export async function seasonInMyGroup(
  member: MemberContext,
  seasonId: string,
): Promise<Pick<Season, 'id' | 'start_date' | 'end_date'> | null> {
  if (!isUuid(seasonId)) return null;
  const { rows } = await pool.query(
    'SELECT id, start_date::text AS start_date, end_date::text AS end_date FROM seasons WHERE id = $1 AND group_id = $2',
    [seasonId, member.group_id],
  );
  return rows[0] ?? null;
}

/**
 * Whose data a read endpoint should return: the `user_id` the client asked for, or the member
 * themself when omitted. Returns null (answer 404) when that profile is not in the member's group.
 */
export async function resolveReadableUserId(
  member: MemberContext,
  requested: unknown,
): Promise<string | null> {
  if (requested === undefined || requested === '') return member.id;
  if (typeof requested !== 'string') return null;
  return (await userInMyGroup(member, requested)) ? requested : null;
}
