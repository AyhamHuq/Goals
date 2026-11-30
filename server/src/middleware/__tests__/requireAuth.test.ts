import { Request, Response } from 'express';
import { requireMember, requireGroupAdmin, requireSession, authUserOf, memberOf } from '../requireAuth';
import { mockMember, mockSignedOut, mockNoProfile, ME_ID, MY_GROUP_ID } from '../../test/auth';

jest.mock('../../auth/currentMember', () => ({ getCurrentMember: jest.fn() }));
import { getCurrentMember } from '../../auth/currentMember';

function makeRes() {
  const json = jest.fn();
  const status = jest.fn().mockReturnValue({ json });
  return { res: { status } as unknown as Response, status, json };
}

const makeReq = () => ({}) as Request;

beforeEach(() => {
  (getCurrentMember as jest.Mock).mockReset();
});

describe('requireMember', () => {
  it('answers 401 without a session', async () => {
    mockSignedOut();
    const { res, status } = makeRes();
    const next = jest.fn();
    await requireMember(makeReq(), res, next);
    expect(status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it('answers 403 no_profile when signed in without a profile', async () => {
    mockNoProfile();
    const { res, status, json } = makeRes();
    const next = jest.fn();
    await requireMember(makeReq(), res, next);
    expect(status).toHaveBeenCalledWith(403);
    expect(json).toHaveBeenCalledWith({ error: 'no_profile' });
    expect(next).not.toHaveBeenCalled();
  });

  it('sets req.member to { id, group_id, role } and continues', async () => {
    mockMember({ role: 'admin' });
    const req = makeReq();
    const next = jest.fn();
    await requireMember(req, makeRes().res, next);
    expect(req.member).toEqual({ id: ME_ID, group_id: MY_GROUP_ID, role: 'admin' });
    expect(next).toHaveBeenCalledWith();
  });

  it('forwards lookup failures to the error handler', async () => {
    const boom = new Error('db down');
    (getCurrentMember as jest.Mock).mockRejectedValue(boom);
    const next = jest.fn();
    await requireMember(makeReq(), makeRes().res, next);
    expect(next).toHaveBeenCalledWith(boom);
  });

  it('does not look the session up twice for one request', async () => {
    mockMember();
    const req = makeReq();
    await requireMember(req, makeRes().res, jest.fn());
    await requireGroupAdmin(req, makeRes().res, jest.fn());
    expect(getCurrentMember).toHaveBeenCalledTimes(1);
  });
});

describe('requireGroupAdmin', () => {
  it('continues for an admin', async () => {
    mockMember({ role: 'admin' });
    const next = jest.fn();
    await requireGroupAdmin(makeReq(), makeRes().res, next);
    expect(next).toHaveBeenCalledWith();
  });

  it('answers 403 for a plain member', async () => {
    mockMember({ role: 'member' });
    const { res, status } = makeRes();
    const next = jest.fn();
    await requireGroupAdmin(makeReq(), res, next);
    expect(status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it('answers 401 without a session and 403 no_profile without a profile', async () => {
    mockSignedOut();
    const a = makeRes();
    await requireGroupAdmin(makeReq(), a.res, jest.fn());
    expect(a.status).toHaveBeenCalledWith(401);

    mockNoProfile();
    const b = makeRes();
    await requireGroupAdmin(makeReq(), b.res, jest.fn());
    expect(b.status).toHaveBeenCalledWith(403);
    expect(b.json).toHaveBeenCalledWith({ error: 'no_profile' });
  });
});

describe('memberOf', () => {
  it('returns req.member', () => {
    const req = { member: { id: ME_ID, group_id: MY_GROUP_ID, role: 'member' } } as Request;
    expect(memberOf(req).id).toBe(ME_ID);
  });

  it('throws on a route that skipped requireMember', () => {
    expect(() => memberOf(makeReq())).toThrow(/requireMember/);
  });
});

describe('requireSession', () => {
  it('answers 401 without a session', async () => {
    mockSignedOut();
    const { res, status } = makeRes();
    const next = jest.fn();
    await requireSession(makeReq(), res, next);
    expect(status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it('lets a login without a profile through and sets req.authUser only', async () => {
    mockNoProfile();
    const req = makeReq();
    const next = jest.fn();
    await requireSession(req, makeRes().res, next);
    expect(next).toHaveBeenCalledWith();
    expect(authUserOf(req).id).toBe('auth-new');
    expect(req.member).toBeUndefined();
  });

  it('also sets req.member when the login has a profile', async () => {
    mockMember({ role: 'admin' });
    const req = makeReq();
    await requireSession(req, makeRes().res, jest.fn());
    expect(req.member).toEqual({ id: ME_ID, group_id: MY_GROUP_ID, role: 'admin' });
    expect(authUserOf(req).email).toBe('me@example.com');
  });

  it('forwards lookup failures to the error handler', async () => {
    const boom = new Error('db down');
    (getCurrentMember as jest.Mock).mockRejectedValue(boom);
    const next = jest.fn();
    await requireSession(makeReq(), makeRes().res, next);
    expect(next).toHaveBeenCalledWith(boom);
  });

  it('authUserOf throws on a route that skipped requireSession', () => {
    expect(() => authUserOf(makeReq())).toThrow(/requireSession/);
  });
});
