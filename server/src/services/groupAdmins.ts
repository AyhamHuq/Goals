import type { Pool, PoolClient } from 'pg';

type Queryable = Pick<Pool | PoolClient, 'query'>;

/** The admins of a group, optionally leaving one out (the admin who just acted). */
export async function adminIdsOf(client: Queryable, groupId: string, exceptId?: string): Promise<string[]> {
  const { rows } = await client.query<{ id: string }>(
    "SELECT id FROM users WHERE group_id = $1 AND role = 'admin' AND ($2::uuid IS NULL OR id <> $2::uuid)",
    [groupId, exceptId ?? null],
  );
  return rows.map((r) => r.id);
}
