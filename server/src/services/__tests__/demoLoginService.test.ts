const mockConfig = { quickLogin: true, demoPassword: 'demo-password' };
jest.mock('../../config', () => ({ config: mockConfig }));
jest.mock('../../db/pool', () => ({ pool: { query: jest.fn() } }));
const mockSignUp = jest.fn();
jest.mock('../../auth/auth', () => ({
  getAuth: jest.fn().mockResolvedValue({ api: { signUpEmail: (...a: unknown[]) => mockSignUp(...a) } }),
}));

import { pool } from '../../db/pool';
import { ensureDemoLogins, DEMO_EMAIL_DOMAIN } from '../demoLoginService';

const mockQuery = pool.query as jest.Mock;

const ALEX = { id: 'aaaaaaaa-0000-4000-8000-000000000001', display_name: 'Alex' };
const SAM = { id: 'bbbbbbbb-0000-4000-8000-000000000002', display_name: 'Sam Smith' };

beforeEach(() => {
  mockQuery.mockReset();
  mockSignUp.mockReset();
  mockConfig.quickLogin = true;
});

describe('ensureDemoLogins', () => {
  it('does nothing unless quickLogin is on', async () => {
    mockConfig.quickLogin = false;
    expect(await ensureDemoLogins()).toBe(0);
    expect(mockQuery).not.toHaveBeenCalled();
    expect(mockSignUp).not.toHaveBeenCalled();
  });

  it('is a no-op when every profile already has a login (idempotent)', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    expect(await ensureDemoLogins()).toBe(0);
    expect(mockSignUp).not.toHaveBeenCalled();
  });

  it('creates an email/password login per unlinked profile and links it', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [ALEX, SAM] }) // profiles without a login
      .mockResolvedValueOnce({ rows: [] }) // alex@demo.local does not exist
      .mockResolvedValueOnce({ rows: [] }) // UPDATE users
      .mockResolvedValueOnce({ rows: [] }) // sam-smith@demo.local does not exist
      .mockResolvedValueOnce({ rows: [] }); // UPDATE users
    mockSignUp
      .mockResolvedValueOnce({ user: { id: 'auth-alex' } })
      .mockResolvedValueOnce({ user: { id: 'auth-sam' } });

    expect(await ensureDemoLogins()).toBe(2);

    expect(mockSignUp).toHaveBeenNthCalledWith(1, {
      body: { name: 'Alex', email: `alex@${DEMO_EMAIL_DOMAIN}`, password: 'demo-password' },
    });
    expect(mockSignUp).toHaveBeenNthCalledWith(2, {
      body: { name: 'Sam Smith', email: `sam-smith@${DEMO_EMAIL_DOMAIN}`, password: 'demo-password' },
    });
    const updates = mockQuery.mock.calls.filter(([sql]) => String(sql).startsWith('UPDATE users'));
    expect(updates.map(([, params]) => params)).toEqual([
      ['auth-alex', ALEX.id],
      ['auth-sam', SAM.id],
    ]);
  });

  it('reuses an existing demo login instead of signing up again (sandbox reset)', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [ALEX] })
      .mockResolvedValueOnce({ rows: [{ id: 'auth-alex' }] }) // login exists
      .mockResolvedValueOnce({ rows: [] }) // ...and is not linked to another profile
      .mockResolvedValueOnce({ rows: [] }); // UPDATE users
    await ensureDemoLogins();
    expect(mockSignUp).not.toHaveBeenCalled();
    expect(mockQuery).toHaveBeenLastCalledWith(expect.stringContaining('UPDATE users'), [
      'auth-alex',
      ALEX.id,
    ]);
  });

  it('gives a second profile with the same name its own suffixed address', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [ALEX] })
      .mockResolvedValueOnce({ rows: [{ id: 'auth-alex' }] }) // alex@demo.local exists
      .mockResolvedValueOnce({ rows: [{ '?column?': 1 }] }) // ...and is linked elsewhere
      .mockResolvedValueOnce({ rows: [] }) // alex-aaaaaaaa@demo.local does not exist
      .mockResolvedValueOnce({ rows: [] }); // UPDATE users
    mockSignUp.mockResolvedValueOnce({ user: { id: 'auth-alex-2' } });
    await ensureDemoLogins();
    expect(mockSignUp).toHaveBeenCalledWith({
      body: expect.objectContaining({ email: 'alex-aaaaaaaa@demo.local' }),
    });
  });
});
