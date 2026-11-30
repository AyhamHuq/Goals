import type { Request } from 'express';
import { pool } from '../db/pool';
import { getAuth } from './auth';
import type { User } from '../types';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
}

export interface CurrentMember {
  authUser: AuthUser | null;
  member: User | null;
}

/**
 * Resolves the Better Auth session for a request and the `users` profile linked to it.
 * This is the single seam route tests mock (jest.mock('.../auth/currentMember')).
 */
export async function getCurrentMember(req: Request): Promise<CurrentMember> {
  const auth = await getAuth();
  const { fromNodeHeaders } = await import('better-auth/node');
  const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
  if (!session) return { authUser: null, member: null };

  const { id, email, name } = session.user;
  const { rows } = await pool.query<User>('SELECT * FROM users WHERE auth_user_id = $1', [id]);
  return { authUser: { id, email, name }, member: rows[0] ?? null };
}
