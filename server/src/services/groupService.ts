import crypto from 'crypto';
import { pool } from '../db/pool';
import { inTransaction } from '../db/transaction';
import { AVATAR_PALETTE, DEFAULT_CATEGORIES } from '../constants/defaultCategories';
import { isUuid } from './accessService';
import { insertCategoryWithUnits } from './categoryUnits';
import type { MemberContext, User } from '../types';

/** No 0/O (zero), 1/I/L (one): codes get read aloud and typed from a chat message. */
export const INVITE_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const INVITE_CODE_LENGTH = 8;

const UNIQUE_VIOLATION = '23505';
const INVITE_CODE_ATTEMPTS = 5;

export function generateInviteCode(): string {
  let code = '';
  for (let i = 0; i < INVITE_CODE_LENGTH; i++) {
    code += INVITE_CODE_ALPHABET[crypto.randomInt(INVITE_CODE_ALPHABET.length)];
  }
  return code;
}

/** Codes are stored upper-case; people type them in any case, with stray spaces. */
export function normalizeInviteCode(raw: string): string {
  return raw.trim().toUpperCase();
}

function errorCode(err: unknown): string | undefined {
  return (err as { code?: string }).code;
}

function isInviteCodeCollision(err: unknown): boolean {
  return (
    errorCode(err) === UNIQUE_VIOLATION &&
    (err as { constraint?: string }).constraint === 'groups_invite_code_key'
  );
}

/** Next free avatar colour and sort position for a group that already has `count` members. */
function nextSlot(count: number): { color: string; sortOrder: number } {
  return { color: AVATAR_PALETTE[count % AVATAR_PALETTE.length], sortOrder: count };
}

// ── Creating a group ───────────────────────────────────────────────────────

export type CreateGroupResult =
  | { status: 'ok'; group: { id: string; name: string; invite_code: string }; member: User }
  | { status: 'already_member' };

/** Creates the group, its first member (as admin) and the default categories in one transaction. */
export async function createGroup(
  authUserId: string,
  name: string,
  displayName: string,
): Promise<CreateGroupResult> {
  for (let attempt = 0; attempt < INVITE_CODE_ATTEMPTS; attempt++) {
    try {
      return await inTransaction(async (client): Promise<CreateGroupResult> => {
        const { rows: groups } = await client.query<{ id: string; name: string; invite_code: string }>(
          'INSERT INTO groups (name, invite_code) VALUES ($1, $2) RETURNING id, name, invite_code',
          [name, generateInviteCode()],
        );
        const group = groups[0];

        const { color, sortOrder } = nextSlot(0);
        const { rows: members } = await client.query<User>(
          `INSERT INTO users (group_id, display_name, avatar_color, sort_order, role, auth_user_id,
                              push_reminders_enabled, reminder_hour, smart_timing, quiet_start, quiet_end)
           SELECT $1, $2, $3, $4, 'admin', $5, g.reminder_default_enabled, g.reminder_default_hour,
                  g.default_smart_timing, g.default_quiet_start, g.default_quiet_end
           FROM groups g WHERE g.id = $1 RETURNING *`,
          [group.id, displayName, color, sortOrder, authUserId],
        );
        const member = members[0];

        await client.query('UPDATE groups SET created_by = $1 WHERE id = $2', [member.id, group.id]);

        // The login has a profile now, so a request it still had waiting is moot
        await client.query(
          "UPDATE group_join_requests SET status = 'cancelled', decided_at = NOW() WHERE auth_user_id = $1 AND status = 'pending'",
          [authUserId],
        );

        for (let i = 0; i < DEFAULT_CATEGORIES.length; i++) {
          await insertCategoryWithUnits(client, group.id, DEFAULT_CATEGORIES[i], i);
        }
        return { status: 'ok', group, member };
      });
    } catch (err) {
      if (isInviteCodeCollision(err)) continue; // astronomically rare: draw another code
      if (errorCode(err) === UNIQUE_VIOLATION) return { status: 'already_member' }; // users.auth_user_id
      throw err;
    }
  }
  throw new Error('Could not generate a unique invite code');
}

// ── Joining a group ────────────────────────────────────────────────────────

export async function lookupGroup(
  code: string,
): Promise<{ name: string; member_count: number } | null> {
  const { rows } = await pool.query<{ name: string; member_count: number }>(
    `SELECT g.name, (SELECT COUNT(*)::int FROM users u WHERE u.group_id = g.id) AS member_count
     FROM groups g WHERE g.invite_code = $1`,
    [normalizeInviteCode(code)],
  );
  return rows[0] ?? null;
}

export interface JoinRequest {
  id: string;
  group_id: string;
  display_name: string;
  status: string;
  created_at: Date;
}

export type CreateJoinRequestResult =
  | { status: 'ok'; request: JoinRequest; group_name: string; admin_ids: string[] }
  | { status: 'not_found' }
  | { status: 'already_pending' };

export async function createJoinRequest(
  authUserId: string,
  code: string,
  displayName: string,
): Promise<CreateJoinRequestResult> {
  const { rows: groups } = await pool.query<{ id: string; name: string }>(
    'SELECT id, name FROM groups WHERE invite_code = $1',
    [normalizeInviteCode(code)],
  );
  const group = groups[0];
  if (!group) return { status: 'not_found' };

  let request: JoinRequest;
  try {
    const { rows } = await pool.query<JoinRequest>(
      `INSERT INTO group_join_requests (group_id, auth_user_id, display_name)
       VALUES ($1, $2, $3)
       RETURNING id, group_id, display_name, status, created_at`,
      [group.id, authUserId, displayName],
    );
    request = rows[0];
  } catch (err) {
    if (errorCode(err) === UNIQUE_VIOLATION) return { status: 'already_pending' };
    throw err;
  }

  const { rows: admins } = await pool.query<{ id: string }>(
    "SELECT id FROM users WHERE group_id = $1 AND role = 'admin'",
    [group.id],
  );
  return { status: 'ok', request, group_name: group.name, admin_ids: admins.map((a) => a.id) };
}

/** Withdraws my pending request. False when there was none. */
export async function cancelJoinRequest(authUserId: string): Promise<boolean> {
  const { rows } = await pool.query(
    `UPDATE group_join_requests SET status = 'cancelled', decided_at = NOW()
     WHERE auth_user_id = $1 AND status = 'pending' RETURNING id`,
    [authUserId],
  );
  return rows.length > 0;
}

export interface PendingRequest {
  id: string;
  group_name: string;
  created_at: Date;
}

export async function getPendingRequest(authUserId: string): Promise<PendingRequest | null> {
  const { rows } = await pool.query<PendingRequest>(
    `SELECT r.id, g.name AS group_name, r.created_at
     FROM group_join_requests r JOIN groups g ON g.id = r.group_id
     WHERE r.auth_user_id = $1 AND r.status = 'pending'`,
    [authUserId],
  );
  return rows[0] ?? null;
}

// ── Looking at my group ────────────────────────────────────────────────────

export interface GroupMember {
  id: string;
  display_name: string;
  avatar_color: string;
  role: 'admin' | 'member';
  claimed: boolean;
}

export interface GroupDetail {
  id: string;
  name: string;
  members: GroupMember[];
  /** Whether the 9 PM "day is about to close" reminder is on (members see it in My reminders). */
  closeout_reminder_enabled: boolean;
  /** Only present for admins. */
  invite_code?: string;
}

export async function getGroupDetail(member: MemberContext): Promise<GroupDetail | null> {
  const { rows: groups } = await pool.query<{ id: string; name: string; invite_code: string; closeout_reminder_enabled: boolean }>(
    'SELECT id, name, invite_code, closeout_reminder_enabled FROM groups WHERE id = $1',
    [member.group_id],
  );
  const group = groups[0];
  if (!group) return null;

  const { rows: members } = await pool.query<GroupMember>(
    `SELECT id, display_name, avatar_color, role, (auth_user_id IS NOT NULL) AS claimed
     FROM users WHERE group_id = $1 ORDER BY sort_order ASC, display_name ASC`,
    [member.group_id],
  );
  const detail: GroupDetail = {
    id: group.id,
    name: group.name,
    members,
    closeout_reminder_enabled: group.closeout_reminder_enabled === true,
  };
  if (member.role === 'admin') detail.invite_code = group.invite_code;
  return detail;
}

// ── Admin: requests ────────────────────────────────────────────────────────

export interface PendingRequestRow {
  id: string;
  display_name: string;
  email: string;
  created_at: Date;
}

export interface UnclaimedProfile {
  id: string;
  display_name: string;
  avatar_color: string;
}

export async function listJoinRequests(
  groupId: string,
): Promise<{ requests: PendingRequestRow[]; unclaimed_profiles: UnclaimedProfile[] }> {
  // A login that got a profile some other way (e.g. a claim link) has nothing left to approve
  const { rows: requests } = await pool.query<PendingRequestRow>(
    `SELECT r.id, r.display_name, a.email, r.created_at
     FROM group_join_requests r JOIN auth_user a ON a.id = r.auth_user_id
     WHERE r.group_id = $1 AND r.status = 'pending'
       AND NOT EXISTS (SELECT 1 FROM users u WHERE u.auth_user_id = r.auth_user_id)
     ORDER BY r.created_at ASC`,
    [groupId],
  );
  const { rows: unclaimed } = await pool.query<UnclaimedProfile>(
    `SELECT id, display_name, avatar_color FROM users
     WHERE group_id = $1 AND auth_user_id IS NULL ORDER BY sort_order ASC, display_name ASC`,
    [groupId],
  );
  return { requests, unclaimed_profiles: unclaimed };
}

export type ApproveResult =
  | { status: 'ok'; member: User }
  | { status: 'not_found' | 'not_pending' | 'already_member' | 'invalid_link' };

/**
 * Approves a request of my group. With `linkUserId` the requester's login is attached to that
 * unclaimed profile (keeping its history); otherwise a new profile is created.
 */
export async function approveJoinRequest(
  admin: MemberContext,
  requestId: string,
  linkUserId?: string,
): Promise<ApproveResult> {
  if (!isUuid(requestId)) return { status: 'not_found' };
  if (linkUserId !== undefined && !isUuid(linkUserId)) return { status: 'invalid_link' };

  try {
    return await inTransaction(async (client): Promise<ApproveResult> => {
      const { rows: requests } = await client.query<{
        auth_user_id: string;
        display_name: string;
        status: string;
      }>(
        `SELECT auth_user_id, display_name, status FROM group_join_requests
         WHERE id = $1 AND group_id = $2 FOR UPDATE`,
        [requestId, admin.group_id],
      );
      const request = requests[0];
      if (!request) return { status: 'not_found' };
      if (request.status !== 'pending') return { status: 'not_pending' };

      const { rows: existing } = await client.query('SELECT 1 FROM users WHERE auth_user_id = $1', [
        request.auth_user_id,
      ]);
      if (existing.length > 0) {
        // Stale: the login got a profile some other way. Close the request so it stops showing up.
        await client.query(
          "UPDATE group_join_requests SET status = 'cancelled', decided_at = NOW() WHERE id = $1",
          [requestId],
        );
        return { status: 'already_member' };
      }

      let member: User;
      if (linkUserId) {
        const { rows } = await client.query<User>(
          `UPDATE users SET auth_user_id = $1
           WHERE id = $2 AND group_id = $3 AND auth_user_id IS NULL RETURNING *`,
          [request.auth_user_id, linkUserId, admin.group_id],
        );
        if (rows.length === 0) return { status: 'invalid_link' };
        member = rows[0];
      } else {
        const { rows: counts } = await client.query<{ count: number }>(
          'SELECT COUNT(*)::int AS count FROM users WHERE group_id = $1',
          [admin.group_id],
        );
        const { color, sortOrder } = nextSlot(counts[0].count);
        const { rows } = await client.query<User>(
          `INSERT INTO users (group_id, display_name, avatar_color, sort_order, role, auth_user_id,
                              push_reminders_enabled, reminder_hour, smart_timing, quiet_start, quiet_end)
           SELECT $1, $2, $3, $4, 'member', $5, g.reminder_default_enabled, g.reminder_default_hour,
                  g.default_smart_timing, g.default_quiet_start, g.default_quiet_end
           FROM groups g WHERE g.id = $1 RETURNING *`,
          [admin.group_id, request.display_name, color, sortOrder, request.auth_user_id],
        );
        member = rows[0];
      }

      await client.query(
        `UPDATE group_join_requests
         SET status = 'approved', linked_user_id = $2, decided_at = NOW(), decided_by = $3
         WHERE id = $1`,
        [requestId, member.id, admin.id],
      );
      return { status: 'ok', member };
    });
  } catch (err) {
    if (errorCode(err) === UNIQUE_VIOLATION) return { status: 'already_member' }; // lost a race
    throw err;
  }
}

export type RejectResult = 'ok' | 'not_found' | 'not_pending';

export async function rejectJoinRequest(admin: MemberContext, requestId: string): Promise<RejectResult> {
  if (!isUuid(requestId)) return 'not_found';
  const { rows } = await pool.query(
    `UPDATE group_join_requests
     SET status = 'rejected', decided_at = NOW(), decided_by = $3
     WHERE id = $1 AND group_id = $2 AND status = 'pending' RETURNING id`,
    [requestId, admin.group_id, admin.id],
  );
  if (rows.length > 0) return 'ok';
  const { rows: exists } = await pool.query(
    'SELECT 1 FROM group_join_requests WHERE id = $1 AND group_id = $2',
    [requestId, admin.group_id],
  );
  return exists.length > 0 ? 'not_pending' : 'not_found';
}

// ── Admin: invite code and roles ───────────────────────────────────────────

/** Replaces the group's invite code; the old link stops working. */
export async function regenerateInviteCode(groupId: string): Promise<string> {
  for (let attempt = 0; attempt < INVITE_CODE_ATTEMPTS; attempt++) {
    const code = generateInviteCode();
    try {
      await pool.query('UPDATE groups SET invite_code = $1 WHERE id = $2', [code, groupId]);
      return code;
    } catch (err) {
      if (!isInviteCodeCollision(err)) throw err;
    }
  }
  throw new Error('Could not generate a unique invite code');
}

export type SetRoleResult =
  | { status: 'ok'; member: GroupMember }
  | { status: 'not_found' }
  | { status: 'last_admin' };

/** Promotes or demotes a member of my group. The last admin cannot be demoted. */
export async function setMemberRole(
  admin: MemberContext,
  targetId: string,
  role: 'admin' | 'member',
): Promise<SetRoleResult> {
  if (!isUuid(targetId)) return { status: 'not_found' };

  return inTransaction(async (client): Promise<SetRoleResult> => {
    // Serialise role changes per group so two admins demoting each other cannot both pass the check
    await client.query('SELECT id FROM groups WHERE id = $1 FOR UPDATE', [admin.group_id]);

    const { rows: targets } = await client.query<{ role: 'admin' | 'member' }>(
      'SELECT role FROM users WHERE id = $1 AND group_id = $2',
      [targetId, admin.group_id],
    );
    if (targets.length === 0) return { status: 'not_found' };

    if (role === 'member' && targets[0].role === 'admin') {
      const { rows: admins } = await client.query<{ count: number }>(
        "SELECT COUNT(*)::int AS count FROM users WHERE group_id = $1 AND role = 'admin'",
        [admin.group_id],
      );
      if (admins[0].count <= 1) return { status: 'last_admin' };
    }

    const { rows } = await client.query<GroupMember>(
      `UPDATE users SET role = $1 WHERE id = $2 AND group_id = $3
       RETURNING id, display_name, avatar_color, role, (auth_user_id IS NOT NULL) AS claimed`,
      [role, targetId, admin.group_id],
    );
    return { status: 'ok', member: rows[0] };
  });
}
