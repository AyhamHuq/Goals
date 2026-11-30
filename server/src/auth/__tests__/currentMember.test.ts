import type { Request } from 'express';

jest.mock('../../db/pool', () => ({
  pool: { query: jest.fn() },
}));
jest.mock('../auth', () => ({
  getAuth: jest.fn(),
}));
jest.mock('better-auth/node', () => ({
  fromNodeHeaders: jest.fn(() => new Headers({ cookie: 'session=abc' })),
}));

import { pool } from '../../db/pool';
import { getAuth } from '../auth';
import { getCurrentMember } from '../currentMember';

const mockQuery = pool.query as jest.Mock;
const getSession = jest.fn();
const req = { headers: { cookie: 'session=abc' } } as unknown as Request;

beforeEach(() => {
  mockQuery.mockReset();
  getSession.mockReset();
  (getAuth as jest.Mock).mockResolvedValue({ api: { getSession } });
});

describe('getCurrentMember', () => {
  it('returns nulls without querying the database when there is no session', async () => {
    getSession.mockResolvedValueOnce(null);
    await expect(getCurrentMember(req)).resolves.toEqual({ authUser: null, member: null });
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('passes the request headers to Better Auth', async () => {
    getSession.mockResolvedValueOnce(null);
    await getCurrentMember(req);
    const { headers } = getSession.mock.calls[0][0];
    expect(headers.get('cookie')).toBe('session=abc');
  });

  it('returns the auth user without a member when no profile is linked', async () => {
    getSession.mockResolvedValueOnce({
      user: { id: 'a1', email: 'a@x.com', name: 'A', image: null },
    });
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await expect(getCurrentMember(req)).resolves.toEqual({
      authUser: { id: 'a1', email: 'a@x.com', name: 'A' },
      member: null,
    });
    expect(mockQuery.mock.calls[0][1]).toEqual(['a1']);
  });

  it('returns the profile linked by auth_user_id', async () => {
    const profile = { id: 'u1', auth_user_id: 'a1', role: 'member' };
    getSession.mockResolvedValueOnce({ user: { id: 'a1', email: 'a@x.com', name: 'A' } });
    mockQuery.mockResolvedValueOnce({ rows: [profile] });
    const result = await getCurrentMember(req);
    expect(result.member).toEqual(profile);
  });
});
