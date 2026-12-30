/**
 * A group's seasons: named stretches of days, like Ramadan, that goals can be put on. Admins write
 * them; every member reads them. A goal on a season has its dates, so changing a season's dates
 * moves its goals in the same transaction.
 */
import type { PoolClient } from 'pg';
import { pool } from '../db/pool';
import { inTransaction } from '../db/transaction';
import { isUuid } from './accessService';
import type { Season, SeasonSummary } from '../types';

export const MAX_SEASONS = 20;
export const MAX_SEASON_DAYS = 366;

export type SeasonInput = Pick<Season, 'name' | 'start_date' | 'end_date'>;

export type SeasonRefusal = { status: 'name_taken' | 'too_many' | 'not_found' };

const UNIQUE_VIOLATION = '23505';

/**
 * Who uses a season counts active goals only: a goal waiting for approval is private to its owner.
 * Five people are enough for the stack of avatars.
 */
const summaries = (where: string) => `
  SELECT s.id, s.name, s.start_date::text AS start_date, s.end_date::text AS end_date,
         (SELECT COUNT(*)::int FROM goals g
          WHERE g.season_id = s.id AND g.status = 'active' AND NOT g.is_archived) AS goal_count,
         COALESCE((
           SELECT json_agg(json_build_object('id', p.id, 'display_name', p.display_name, 'avatar_color', p.avatar_color)
                           ORDER BY p.sort_order, p.created_at)
           FROM (
             SELECT u.* FROM users u
             WHERE EXISTS (SELECT 1 FROM goals g
                           WHERE g.user_id = u.id AND g.season_id = s.id AND g.status = 'active' AND NOT g.is_archived)
             ORDER BY u.sort_order, u.created_at
             LIMIT 5
           ) p
         ), '[]') AS people
  FROM seasons s
  WHERE ${where}
  ORDER BY s.start_date, s.end_date, s.name`;

/** The group's seasons, soonest first, past ones included. */
export async function listSeasons(groupId: string): Promise<SeasonSummary[]> {
  const { rows } = await pool.query<SeasonSummary>(summaries('s.group_id = $1'), [groupId]);
  return rows;
}

async function summaryOf(client: PoolClient, id: string): Promise<SeasonSummary> {
  const { rows } = await client.query<SeasonSummary>(summaries('s.id = $1'), [id]);
  return rows[0];
}

/** Runs a write, answering `name_taken` when the group already has a season of that name. */
async function uniquelyNamed<T>(work: (client: PoolClient) => Promise<T>): Promise<T | SeasonRefusal> {
  try {
    return await inTransaction(work);
  } catch (err) {
    if ((err as { code?: string }).code === UNIQUE_VIOLATION) return { status: 'name_taken' };
    throw err;
  }
}

export async function createSeason(
  groupId: string,
  userId: string,
  season: SeasonInput,
): Promise<{ status: 'ok'; season: SeasonSummary } | SeasonRefusal> {
  return uniquelyNamed(async (client) => {
    // One add at a time per group, so two cannot both be the last one
    await client.query('SELECT 1 FROM groups WHERE id = $1 FOR UPDATE', [groupId]);
    const { rows: count } = await client.query<{ n: number }>(
      'SELECT COUNT(*)::int AS n FROM seasons WHERE group_id = $1',
      [groupId],
    );
    if (count[0].n >= MAX_SEASONS) return { status: 'too_many' as const };
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO seasons (group_id, name, start_date, end_date, created_by)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [groupId, season.name, season.start_date, season.end_date, userId],
    );
    return { status: 'ok' as const, season: await summaryOf(client, rows[0].id) };
  });
}

/**
 * Renames or moves a season. Its goals take the new dates; their schedules stay, and whatever in
 * one falls outside the dates is ignored by goalPlan. `moved` counts the goals the group can see:
 * the ones waiting for approval move too, without saying how many there are.
 */
export async function updateSeason(
  groupId: string,
  id: string,
  season: SeasonInput,
): Promise<{ status: 'ok'; season: SeasonSummary; moved: number } | SeasonRefusal> {
  if (!isUuid(id)) return { status: 'not_found' };
  return uniquelyNamed(async (client) => {
    const { rowCount } = await client.query(
      `UPDATE seasons SET name = $3, start_date = $4, end_date = $5, updated_at = NOW()
       WHERE id = $1 AND group_id = $2`,
      [id, groupId, season.name, season.start_date, season.end_date],
    );
    if (!rowCount) return { status: 'not_found' as const };
    const { rows } = await client.query<{ visible: boolean }>(
      `UPDATE goals SET start_date = $2, end_date = $3, updated_at = NOW()
       WHERE season_id = $1 AND (start_date <> $2::date OR end_date <> $3::date)
       RETURNING status = 'active' AND NOT is_archived AS visible`,
      [id, season.start_date, season.end_date],
    );
    return { status: 'ok' as const, season: await summaryOf(client, id), moved: rows.filter((r) => r.visible).length };
  });
}

/** Removes a season. Its goals keep the dates they have (the foreign key sets season_id to null). */
export async function deleteSeason(groupId: string, id: string): Promise<boolean> {
  if (!isUuid(id)) return false;
  const { rowCount } = await pool.query('DELETE FROM seasons WHERE id = $1 AND group_id = $2', [id, groupId]);
  return !!rowCount;
}
