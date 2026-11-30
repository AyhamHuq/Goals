import { config } from '../../config';

jest.mock('../../db/pool', () => ({
  pool: { query: jest.fn() },
}));

import { pool } from '../../db/pool';
import { syncAdminRole } from '../claimService';

const mockQuery = pool.query as jest.Mock;
const original = config.adminUserId;

beforeEach(() => {
  mockQuery.mockReset();
  mockQuery.mockResolvedValue({ rows: [] });
});
afterAll(() => {
  config.adminUserId = original;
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
