import { config } from '../../config';

jest.mock('../../db/pool', () => ({
  pool: { query: jest.fn() },
}));

import { pool } from '../../db/pool';
import { createClaimToken, hashClaimToken, syncAdminRole } from '../claimService';

const mockQuery = pool.query as jest.Mock;
const original = config.adminUserId;

beforeEach(() => {
  mockQuery.mockReset();
  mockQuery.mockResolvedValue({ rows: [] });
});
afterAll(() => {
  config.adminUserId = original;
});

describe('createClaimToken', () => {
  it('stores only the hash of the returned token for the profile', async () => {
    const token = await createClaimToken('profile-1');
    expect(mockQuery).toHaveBeenCalledTimes(1);
    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toMatch(/INSERT INTO profile_claims/);
    expect(params[0]).toBe('profile-1');
    expect(params[1]).toBe(hashClaimToken(token));
    expect(JSON.stringify(params)).not.toContain(token);
  });

  it("retires the profile's older unused links in the same statement as the new one", async () => {
    await createClaimToken('profile-1');
    expect(mockQuery).toHaveBeenCalledTimes(1);
    const sql: string = mockQuery.mock.calls[0][0];
    // One statement, so a crash cannot leave the old links alive or the profile with no link
    expect(sql).toMatch(
      /UPDATE profile_claims SET used_at = NOW\(\)\s+WHERE user_id = \$1 AND used_at IS NULL/,
    );
    expect(sql.indexOf('UPDATE profile_claims')).toBeLessThan(sql.indexOf('INSERT INTO profile_claims'));
  });

  it('does not block re-claiming a profile that already has a login', async () => {
    // No lookup of users.auth_user_id: re-claiming is the forgot-password fallback
    await createClaimToken('profile-with-login');
    expect(mockQuery.mock.calls[0][0]).not.toMatch(/auth_user_id/);
  });
});

describe('syncAdminRole', () => {
  it('does nothing when ADMIN_USER_ID is not set', async () => {
    config.adminUserId = '';
    await syncAdminRole();
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('promotes the configured user, and only when not already admin (idempotent)', async () => {
    config.adminUserId = 'user-1';
    await syncAdminRole();
    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toMatch(/UPDATE users SET role = 'admin'/);
    expect(sql).toMatch(/role <> 'admin'/);
    expect(params).toEqual(['user-1']);
  });
});
