jest.mock('../../db/pool', () => {
  const query = jest.fn();
  return { pool: { query, connect: jest.fn(async () => ({ query, release: jest.fn() })) } };
});

import { pool } from '../../db/pool';
import { DEFAULT_CATEGORIES } from '../../constants/defaultCategories';
import {
  INVITE_CODE_ALPHABET,
  INVITE_CODE_LENGTH,
  approveJoinRequest,
  cancelJoinRequest,
  createGroup,
  createJoinRequest,
  generateInviteCode,
  getGroupDetail,
  getPendingRequest,
  listJoinRequests,
  lookupGroup,
  normalizeInviteCode,
  regenerateInviteCode,
  rejectJoinRequest,
  setMemberRole,
} from '../groupService';

const mockQuery = pool.query as jest.Mock;

const ADMIN = { id: '11111111-1111-4111-8111-111111111111', group_id: '22222222-2222-4222-8222-222222222222', role: 'admin' as const };
const REQUEST_ID = '44444444-4444-4444-8444-444444444444';
const PROFILE_ID = '55555555-5555-4555-8555-555555555555';

type Route = [RegExp, unknown | (() => unknown)];

/** Answers each query by matching its SQL; anything unmatched (BEGIN, COMMIT, ...) gets no rows. */
function routeQueries(...routes: Route[]): void {
  mockQuery.mockImplementation(async (sql: string) => {
    for (const [pattern, result] of routes) {
      if (pattern.test(sql)) {
        const value = typeof result === 'function' ? (result as () => unknown)() : result;
        if (value instanceof Error) throw value;
        return value;
      }
    }
    return { rows: [] };
  });
}

const sqlOf = (call: unknown[]) => String(call[0]);
const calls = (pattern: RegExp) => mockQuery.mock.calls.filter((c) => pattern.test(sqlOf(c)));
const uniqueViolation = (constraint?: string) =>
  Object.assign(new Error('duplicate key'), { code: '23505', constraint });

beforeEach(() => {
  mockQuery.mockReset();
  mockQuery.mockResolvedValue({ rows: [] });
});

describe('generateInviteCode', () => {
  it('is 8 characters from the unambiguous alphabet', () => {
    for (let i = 0; i < 200; i++) {
      const code = generateInviteCode();
      expect(code).toHaveLength(INVITE_CODE_LENGTH);
      for (const ch of code) expect(INVITE_CODE_ALPHABET).toContain(ch);
    }
  });

  it('never uses look-alike characters', () => {
    expect(INVITE_CODE_ALPHABET).not.toMatch(/[01OIL]/);
    expect(new Set(INVITE_CODE_ALPHABET).size).toBe(INVITE_CODE_ALPHABET.length);
  });

  it('does not repeat', () => {
    const codes = new Set(Array.from({ length: 500 }, generateInviteCode));
    expect(codes.size).toBe(500);
  });
});

describe('normalizeInviteCode', () => {
  it('trims and upper-cases', () => {
    expect(normalizeInviteCode('  ab3dk9xz \n')).toBe('AB3DK9XZ');
  });
});

describe('createGroup', () => {
  const group = { id: 'g1', name: 'The Smiths', invite_code: 'ABCD2345' };
  const member = { id: 'm1', group_id: 'g1', display_name: 'Sam', role: 'admin', auth_user_id: 'auth-1' };

  it('creates the group, the admin profile, created_by and default categories in one transaction', async () => {
    routeQueries([/INSERT INTO groups/, { rows: [group] }], [/INSERT INTO users/, { rows: [member] }], [/INSERT INTO categories/, { rows: [{ id: 'cat-1' }] }]);

    const result = await createGroup('auth-1', 'The Smiths', 'Sam');

    expect(result).toEqual({ status: 'ok', group, member });
    const sql = mockQuery.mock.calls.map(sqlOf);
    expect(sql[0]).toBe('BEGIN');
    expect(sql[sql.length - 1]).toBe('COMMIT');

    const [groupInsert] = calls(/INSERT INTO groups/);
    expect(groupInsert[1][0]).toBe('The Smiths');
    expect(groupInsert[1][1]).toMatch(new RegExp(`^[${INVITE_CODE_ALPHABET}]{8}$`));

    const [userInsert] = calls(/INSERT INTO users/);
    expect(sqlOf(userInsert)).toMatch(/'admin'/);
    expect(userInsert[1]).toEqual(['g1', 'Sam', expect.stringMatching(/^#[0-9a-f]{6}$/i), 0, 'auth-1']);

    expect(calls(/UPDATE groups SET created_by/)[0][1]).toEqual(['m1', 'g1']);

    const categories = calls(/INSERT INTO categories/);
    expect(categories.map((c) => c[1][1])).toEqual(DEFAULT_CATEGORIES.map((c) => c.name));
    expect(categories.every((c) => c[1][0] === 'g1')).toBe(true);
  });

  it('gives each default category its icon key, goal type and one main unit', async () => {
    let n = 0;
    routeQueries(
      [/INSERT INTO groups/, { rows: [group] }],
      [/INSERT INTO users/, { rows: [member] }],
      [/INSERT INTO categories/, () => ({ rows: [{ id: `cat-${n++}` }] })],
    );
    await createGroup('auth-1', 'The Smiths', 'Sam');

    const categories = calls(/INSERT INTO categories/);
    expect(categories.map((c) => c[1].slice(1))).toEqual(
      DEFAULT_CATEGORIES.map((c, i) => [c.name, c.icon, i, c.goal_type]),
    );

    const units = calls(/INSERT INTO category_units/);
    expect(units).toHaveLength(DEFAULT_CATEGORIES.length);
    units.forEach((u, i) => {
      expect(sqlOf(u)).toMatch(/to_base/);
      expect(u[1]).toEqual([`cat-${i}`, DEFAULT_CATEGORIES[i].units[0].name, 1, true, 0]);
    });
    // Created in the same transaction
    const sql = mockQuery.mock.calls.map(sqlOf);
    const unitInserts = sql.filter((s) => /INSERT INTO category_units/.test(s));
    const lastUnitInsert = sql.lastIndexOf(unitInserts[unitInserts.length - 1]);
    expect(sql.lastIndexOf('COMMIT')).toBeGreaterThan(lastUnitInsert);
  });

  it('seeds the six default types with their main units', () => {
    expect(DEFAULT_CATEGORIES.map((c) => [c.name, c.units.map((u) => u.name)])).toEqual([
      ['Fitness', ['minutes']],
      ['Health', ['days']],
      ['Reading', ['pages']],
      ['Learning', ['minutes']],
      ['Professional Learning', ['hours']],
      ['Mindfulness', ['minutes']],
    ]);
    expect(DEFAULT_CATEGORIES.every((c) => c.goal_type === 'accumulation')).toBe(true);
    expect(DEFAULT_CATEGORIES.map((c) => c.icon)).toEqual([
      'pulse', 'heart', 'bookmark', 'cap', 'case', 'leaf',
    ]);
  });

  it('cancels the pending join request in the same transaction', async () => {
    routeQueries([/INSERT INTO groups/, { rows: [group] }], [/INSERT INTO users/, { rows: [member] }], [/INSERT INTO categories/, { rows: [{ id: 'cat-1' }] }]);
    await createGroup('auth-1', 'The Smiths', 'Sam');

    const [cancel] = calls(/UPDATE group_join_requests/);
    expect(sqlOf(cancel)).toMatch(/status = 'cancelled'/);
    expect(sqlOf(cancel)).toMatch(/status = 'pending'/);
    expect(cancel[1]).toEqual(['auth-1']);
    const sql = mockQuery.mock.calls.map(sqlOf);
    expect(sql.indexOf(sqlOf(cancel))).toBeGreaterThan(sql.findIndex((s) => /INSERT INTO users/.test(s)));
    expect(sql.indexOf(sqlOf(cancel))).toBeLessThan(sql.indexOf('COMMIT'));
  });

  it('answers already_member (and rolls back) when the login already has a profile', async () => {
    routeQueries(
      [/INSERT INTO groups/, { rows: [group] }],
      [/INSERT INTO users/, () => uniqueViolation('users_auth_user_id_key')],
    );
    expect(await createGroup('auth-1', 'The Smiths', 'Sam')).toEqual({ status: 'already_member' });
    expect(mockQuery.mock.calls.map(sqlOf)).toContain('ROLLBACK');
    expect(mockQuery.mock.calls.map(sqlOf)).not.toContain('COMMIT');
  });

  it('draws another code when the invite code collides', async () => {
    let inserts = 0;
    routeQueries(
      [
        /INSERT INTO groups/,
        () => {
          if (inserts++ === 0) return uniqueViolation('groups_invite_code_key');
          return { rows: [group] };
        },
      ],
      [/INSERT INTO users/, { rows: [member] }],
      [/INSERT INTO categories/, { rows: [{ id: 'cat-1' }] }],
    );
    const result = await createGroup('auth-1', 'The Smiths', 'Sam');
    expect(result.status).toBe('ok');
    expect(calls(/INSERT INTO groups/)).toHaveLength(2);
    expect(calls(/INSERT INTO groups/)[0][1][1]).not.toBe(calls(/INSERT INTO groups/)[1][1][1]);
  });

  it('rolls back and rethrows unexpected errors', async () => {
    routeQueries([/INSERT INTO groups/, () => new Error('boom')]);
    await expect(createGroup('auth-1', 'X', 'Y')).rejects.toThrow('boom');
    expect(mockQuery.mock.calls.map(sqlOf)).toContain('ROLLBACK');
  });
});

describe('lookupGroup', () => {
  it('looks the code up normalised, and returns name and member count', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ name: 'The Smiths', member_count: 3 }] });
    expect(await lookupGroup(' ab3dk9xz ')).toEqual({ name: 'The Smiths', member_count: 3 });
    expect(mockQuery.mock.calls[0][1]).toEqual(['AB3DK9XZ']);
  });

  it('returns null for an unknown code', async () => {
    expect(await lookupGroup('NOPE')).toBeNull();
  });
});

describe('createJoinRequest', () => {
  it('returns not_found for an unknown code', async () => {
    expect(await createJoinRequest('auth-1', 'nope', 'Sam')).toEqual({ status: 'not_found' });
  });

  it('creates a pending request and lists the group admins to notify', async () => {
    const request = { id: 'r1', group_id: 'g1', display_name: 'Sam', status: 'pending' };
    routeQueries(
      [/FROM groups WHERE invite_code/, { rows: [{ id: 'g1', name: 'The Smiths' }] }],
      [/INSERT INTO group_join_requests/, { rows: [request] }],
      [/role = 'admin'/, { rows: [{ id: 'a1' }, { id: 'a2' }] }],
    );
    const result = await createJoinRequest('auth-1', 'abcd2345', 'Sam');
    expect(result).toEqual({ status: 'ok', request, group_name: 'The Smiths', admin_ids: ['a1', 'a2'] });
    expect(calls(/FROM groups WHERE invite_code/)[0][1]).toEqual(['ABCD2345']);
    expect(calls(/INSERT INTO group_join_requests/)[0][1]).toEqual(['g1', 'auth-1', 'Sam']);
  });

  it('answers already_pending when the login has an open request', async () => {
    routeQueries(
      [/FROM groups WHERE invite_code/, { rows: [{ id: 'g1', name: 'The Smiths' }] }],
      [/INSERT INTO group_join_requests/, () => uniqueViolation()],
    );
    expect(await createJoinRequest('auth-1', 'abcd2345', 'Sam')).toEqual({ status: 'already_pending' });
  });
});

describe('cancelJoinRequest', () => {
  it('only cancels my own pending request', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ id: 'r1' }] });
    expect(await cancelJoinRequest('auth-1')).toBe(true);
    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toMatch(/status = 'cancelled'/);
    expect(sql).toMatch(/status = 'pending'/);
    expect(params).toEqual(['auth-1']);
  });

  it('returns false when there is nothing to cancel', async () => {
    expect(await cancelJoinRequest('auth-1')).toBe(false);
  });
});

describe('getPendingRequest', () => {
  it('returns the group name with the request', async () => {
    const row = { id: 'r1', group_name: 'The Smiths', created_at: new Date() };
    mockQuery.mockResolvedValueOnce({ rows: [row] });
    expect(await getPendingRequest('auth-1')).toEqual(row);
  });

  it('returns null when none is pending', async () => {
    expect(await getPendingRequest('auth-1')).toBeNull();
  });
});

describe('getGroupDetail', () => {
  const rows = [
    { id: 'm1', display_name: 'Sam', avatar_color: '#1976d2', role: 'admin', claimed: true },
    { id: 'm2', display_name: 'Alex', avatar_color: '#388e3c', role: 'member', claimed: false },
  ];

  it('includes the invite code for an admin', async () => {
    routeQueries(
      [/FROM groups WHERE id/, { rows: [{ id: 'g1', name: 'The Smiths', invite_code: 'ABCD2345', closeout_reminder_enabled: true }] }],
      [/FROM users WHERE group_id/, { rows }],
    );
    expect(await getGroupDetail(ADMIN)).toEqual({
      id: 'g1',
      name: 'The Smiths',
      members: rows,
      closeout_reminder_enabled: true,
      invite_code: 'ABCD2345',
    });
  });

  it('tells every member whether the close-out reminder is on', async () => {
    routeQueries(
      [/FROM groups WHERE id/, { rows: [{ id: 'g1', name: 'The Smiths', invite_code: 'ABCD2345', closeout_reminder_enabled: true }] }],
      [/FROM users WHERE group_id/, { rows }],
    );
    expect(await getGroupDetail({ ...ADMIN, role: 'member' })).toMatchObject({ closeout_reminder_enabled: true });
  });

  it('leaves the invite code out for a plain member', async () => {
    routeQueries(
      [/FROM groups WHERE id/, { rows: [{ id: 'g1', name: 'The Smiths', invite_code: 'ABCD2345', closeout_reminder_enabled: true }] }],
      [/FROM users WHERE group_id/, { rows }],
    );
    const detail = await getGroupDetail({ ...ADMIN, role: 'member' });
    expect(detail).not.toHaveProperty('invite_code');
    expect(JSON.stringify(detail)).not.toContain('ABCD2345');
  });

  it('only reads my own group', async () => {
    await getGroupDetail(ADMIN);
    expect(mockQuery.mock.calls[0][1]).toEqual([ADMIN.group_id]);
  });
});

describe('listJoinRequests', () => {
  it('lists my group pending requests and its unclaimed profiles', async () => {
    const requests = [{ id: 'r1', display_name: 'Sam', email: 's@example.com', created_at: new Date() }];
    const unclaimed = [{ id: 'u1', display_name: 'Old Sam', avatar_color: '#1976d2' }];
    routeQueries(
      [/FROM group_join_requests/, { rows: requests }],
      [/auth_user_id IS NULL/, { rows: unclaimed }],
    );
    expect(await listJoinRequests(ADMIN.group_id)).toEqual({ requests, unclaimed_profiles: unclaimed });
    expect(calls(/FROM group_join_requests/)[0][1]).toEqual([ADMIN.group_id]);
    expect(calls(/auth_user_id IS NULL/)[0][1]).toEqual([ADMIN.group_id]);
  });

  it('skips requests whose login already has a profile', async () => {
    await listJoinRequests(ADMIN.group_id);
    expect(sqlOf(mockQuery.mock.calls[0])).toMatch(/NOT EXISTS/);
  });
});

describe('approveJoinRequest', () => {
  const pending = { auth_user_id: 'auth-9', display_name: 'Sam', status: 'pending' };
  const newMember = { id: 'm9', group_id: ADMIN.group_id, display_name: 'Sam', auth_user_id: 'auth-9' };

  it('creates a new profile with a palette colour and records the decision', async () => {
    routeQueries(
      [/FROM group_join_requests/, { rows: [pending] }],
      [/COUNT\(\*\)/, { rows: [{ count: 2 }] }],
      [/INSERT INTO users/, { rows: [newMember] }],
    );
    const result = await approveJoinRequest(ADMIN, REQUEST_ID);
    expect(result).toEqual({ status: 'ok', member: newMember });

    expect(calls(/FROM group_join_requests/)[0][1]).toEqual([REQUEST_ID, ADMIN.group_id]);
    const [insert] = calls(/INSERT INTO users/);
    expect(insert[1]).toEqual([ADMIN.group_id, 'Sam', expect.stringMatching(/^#/), 2, 'auth-9']);
    // The new profile starts with the group's reminder defaults
    expect(sqlOf(insert)).toMatch(/reminder_default_enabled/);
    expect(sqlOf(insert)).toMatch(/reminder_default_hour/);
    expect(sqlOf(insert)).toMatch(/g\.default_smart_timing, g\.default_quiet_start, g\.default_quiet_end/);
    const [decision] = calls(/SET status = 'approved'/);
    expect(decision[1]).toEqual([REQUEST_ID, 'm9', ADMIN.id]);
    expect(mockQuery.mock.calls.map(sqlOf)).toContain('COMMIT');
  });

  it('with link_user_id attaches the login to that unclaimed profile of my group, keeping its history', async () => {
    const linked = { id: PROFILE_ID, group_id: ADMIN.group_id, display_name: 'Old Sam', auth_user_id: 'auth-9' };
    routeQueries(
      [/FROM group_join_requests/, { rows: [pending] }],
      [/UPDATE users SET auth_user_id/, { rows: [linked] }],
    );
    const result = await approveJoinRequest(ADMIN, REQUEST_ID, PROFILE_ID);
    expect(result).toEqual({ status: 'ok', member: linked });

    const [update] = calls(/UPDATE users SET auth_user_id/);
    expect(sqlOf(update)).toMatch(/auth_user_id IS NULL/);
    expect(sqlOf(update)).toMatch(/group_id = \$3/);
    expect(update[1]).toEqual(['auth-9', PROFILE_ID, ADMIN.group_id]);
    expect(calls(/INSERT INTO users/)).toHaveLength(0);
    expect(calls(/SET status = 'approved'/)[0][1]).toEqual([REQUEST_ID, PROFILE_ID, ADMIN.id]);
  });

  it('rejects a link target that is claimed or in another group, without approving', async () => {
    routeQueries(
      [/FROM group_join_requests/, { rows: [pending] }],
      [/UPDATE users SET auth_user_id/, { rows: [] }],
    );
    expect(await approveJoinRequest(ADMIN, REQUEST_ID, PROFILE_ID)).toEqual({ status: 'invalid_link' });
    expect(calls(/SET status = 'approved'/)).toHaveLength(0);
  });

  it('rejects a malformed link_user_id before touching the database', async () => {
    expect(await approveJoinRequest(ADMIN, REQUEST_ID, 'nope')).toEqual({ status: 'invalid_link' });
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('answers not_found for another group request or a malformed id', async () => {
    expect(await approveJoinRequest(ADMIN, REQUEST_ID)).toEqual({ status: 'not_found' });
    mockQuery.mockClear();
    expect(await approveJoinRequest(ADMIN, 'nope')).toEqual({ status: 'not_found' });
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it.each(['approved', 'rejected', 'cancelled'])('answers not_pending for a %s request', async (status) => {
    routeQueries([/FROM group_join_requests/, { rows: [{ ...pending, status }] }]);
    expect(await approveJoinRequest(ADMIN, REQUEST_ID)).toEqual({ status: 'not_pending' });
    expect(calls(/INSERT INTO users/)).toHaveLength(0);
  });

  it('answers already_member when the requester already has a profile, and closes the stale request', async () => {
    routeQueries(
      [/FROM group_join_requests/, { rows: [pending] }],
      [/SELECT 1 FROM users WHERE auth_user_id/, { rows: [{ '?column?': 1 }] }],
    );
    expect(await approveJoinRequest(ADMIN, REQUEST_ID)).toEqual({ status: 'already_member' });
    expect(calls(/INSERT INTO users/)).toHaveLength(0);
    const [cancel] = calls(/SET status = 'cancelled'/);
    expect(cancel[1]).toEqual([REQUEST_ID]);
    expect(mockQuery.mock.calls.map(sqlOf)).toContain('COMMIT'); // the cancel must be kept
  });

  it('answers already_member when a concurrent approval wins the unique login constraint', async () => {
    routeQueries(
      [/FROM group_join_requests/, { rows: [pending] }],
      [/COUNT\(\*\)/, { rows: [{ count: 0 }] }],
      [/INSERT INTO users/, () => uniqueViolation()],
    );
    expect(await approveJoinRequest(ADMIN, REQUEST_ID)).toEqual({ status: 'already_member' });
  });
});

describe('rejectJoinRequest', () => {
  it('marks a pending request of my group rejected', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ id: REQUEST_ID }] });
    expect(await rejectJoinRequest(ADMIN, REQUEST_ID)).toBe('ok');
    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toMatch(/status = 'rejected'/);
    expect(sql).toMatch(/group_id = \$2/);
    expect(params).toEqual([REQUEST_ID, ADMIN.group_id, ADMIN.id]);
  });

  it('answers not_found when it is not in my group, not_pending when already decided', async () => {
    expect(await rejectJoinRequest(ADMIN, REQUEST_ID)).toBe('not_found');
    routeQueries([/SELECT 1 FROM group_join_requests/, { rows: [{}] }]);
    expect(await rejectJoinRequest(ADMIN, REQUEST_ID)).toBe('not_pending');
    expect(await rejectJoinRequest(ADMIN, 'nope')).toBe('not_found');
  });
});

describe('regenerateInviteCode', () => {
  it('stores and returns a fresh code for my group', async () => {
    const code = await regenerateInviteCode(ADMIN.group_id);
    expect(code).toMatch(new RegExp(`^[${INVITE_CODE_ALPHABET}]{8}$`));
    expect(mockQuery.mock.calls[0][1]).toEqual([code, ADMIN.group_id]);
  });

  it('retries on a code collision', async () => {
    mockQuery.mockRejectedValueOnce(uniqueViolation('groups_invite_code_key'));
    await regenerateInviteCode(ADMIN.group_id);
    expect(mockQuery).toHaveBeenCalledTimes(2);
  });
});

describe('setMemberRole', () => {
  const updated = { id: PROFILE_ID, display_name: 'Alex', avatar_color: '#388e3c', role: 'admin', claimed: true };

  it('promotes a member of my group', async () => {
    routeQueries(
      [/SELECT role FROM users/, { rows: [{ role: 'member' }] }],
      [/UPDATE users SET role/, { rows: [updated] }],
    );
    expect(await setMemberRole(ADMIN, PROFILE_ID, 'admin')).toEqual({ status: 'ok', member: updated });
    expect(calls(/SELECT role FROM users/)[0][1]).toEqual([PROFILE_ID, ADMIN.group_id]);
    expect(calls(/UPDATE users SET role/)[0][1]).toEqual(['admin', PROFILE_ID, ADMIN.group_id]);
  });

  it('demotes an admin while another admin remains', async () => {
    routeQueries(
      [/SELECT role FROM users/, { rows: [{ role: 'admin' }] }],
      [/COUNT\(\*\)/, { rows: [{ count: 2 }] }],
      [/UPDATE users SET role/, { rows: [{ ...updated, role: 'member' }] }],
    );
    expect((await setMemberRole(ADMIN, PROFILE_ID, 'member')).status).toBe('ok');
  });

  it('refuses to demote the last admin', async () => {
    routeQueries(
      [/SELECT role FROM users/, { rows: [{ role: 'admin' }] }],
      [/COUNT\(\*\)/, { rows: [{ count: 1 }] }],
    );
    expect(await setMemberRole(ADMIN, ADMIN.id, 'member')).toEqual({ status: 'last_admin' });
    expect(calls(/UPDATE users SET role/)).toHaveLength(0);
  });

  it('locks the group row first so concurrent demotions are serialised', async () => {
    routeQueries([/SELECT role FROM users/, { rows: [{ role: 'member' }] }]);
    await setMemberRole(ADMIN, PROFILE_ID, 'admin');
    expect(sqlOf(mockQuery.mock.calls[1])).toMatch(/FROM groups WHERE id = \$1 FOR UPDATE/);
  });

  it('answers not_found for someone outside my group or a malformed id', async () => {
    expect(await setMemberRole(ADMIN, PROFILE_ID, 'admin')).toEqual({ status: 'not_found' });
    mockQuery.mockClear();
    expect(await setMemberRole(ADMIN, 'nope', 'admin')).toEqual({ status: 'not_found' });
    expect(mockQuery).not.toHaveBeenCalled();
  });
});
