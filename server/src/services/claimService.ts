import crypto from 'crypto';
import { pool } from '../db/pool';
import { config } from '../config';
import type { User } from '../types';

const CLAIM_LIFETIME_MS = 14 * 24 * 60 * 60 * 1000;

export function hashClaimToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export type RedeemResult =
  | { status: 'ok'; member: User }
  | { status: 'not_found' | 'expired' | 'conflict' };

/**
 * Creates a single-use claim token for a profile. Only the sha256 hash is stored.
 * The profile's older unused links stop working in the same statement, so a link that was
 * shared or leaked earlier cannot be used once a fresh one is issued. A profile that already
 * has a login can still be re-claimed (the forgot-password fallback).
 */
export async function createClaimToken(userId: string): Promise<string> {
  const token = crypto.randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + CLAIM_LIFETIME_MS);
  await pool.query(
    `WITH retired AS (
       UPDATE profile_claims SET used_at = NOW()
       WHERE user_id = $1 AND used_at IS NULL
     )
     INSERT INTO profile_claims (user_id, token_hash, expires_at) VALUES ($1, $2, $3)`,
    [userId, hashClaimToken(token), expiresAt.toISOString()],
  );
  return token;
}

/**
 * Attaches a login to the profile the token was issued for. Re-claiming replaces the
 * profile's previous login, which doubles as the "forgot password" fallback.
 */
export async function redeemClaimToken(token: string, authUserId: string): Promise<RedeemResult> {
  const tokenHash = hashClaimToken(token);

  const { rows: claims } = await pool.query<{
    user_id: string;
    expires_at: string | Date;
    used_at: string | Date | null;
  }>('SELECT user_id, expires_at, used_at FROM profile_claims WHERE token_hash = $1', [tokenHash]);
  const claim = claims[0];
  if (!claim) return { status: 'not_found' };
  if (claim.used_at || new Date(claim.expires_at).getTime() <= Date.now()) {
    return { status: 'expired' };
  }

  // One login maps to at most one profile. Checked before consuming the token so a
  // conflicting attempt does not burn the link.
  const { rows: linked } = await pool.query(
    'SELECT id FROM users WHERE auth_user_id = $1 AND id <> $2',
    [authUserId, claim.user_id],
  );
  if (linked.length > 0) return { status: 'conflict' };

  try {
    // Consume the token and link the profile in one statement so neither half can
    // succeed alone, and a concurrent redeem loses cleanly. The same statement closes any
    // join request the login had waiting: it has a profile now (a CTE runs even though
    // nothing reads from it, and only when the claim was valid, hence the EXISTS).
    const { rows } = await pool.query<User>(
      `WITH claim AS (
         UPDATE profile_claims SET used_at = NOW()
         WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW()
         RETURNING user_id
       ),
       cancelled AS (
         UPDATE group_join_requests SET status = 'cancelled', decided_at = NOW()
         WHERE auth_user_id = $2 AND status = 'pending' AND EXISTS (SELECT 1 FROM claim)
       )
       UPDATE users SET auth_user_id = $2
       WHERE id = (SELECT user_id FROM claim)
       RETURNING *`,
      [tokenHash, authUserId],
    );
    if (rows.length === 0) return { status: 'expired' };
    return { status: 'ok', member: rows[0] };
  } catch (err) {
    if ((err as { code?: string }).code === '23505') return { status: 'conflict' };
    throw err;
  }
}

/** Makes ADMIN_USER_ID an admin of their group. Idempotent; safe to run on every start. */
export async function syncAdminRole(): Promise<void> {
  if (!config.adminUserId) return;
  await pool.query("UPDATE users SET role = 'admin' WHERE id = $1 AND role <> 'admin'", [
    config.adminUserId,
  ]);
}
