jest.mock('../../db/pool', () => ({ pool: { query: jest.fn() } }));

import { pool } from '../../db/pool';
import {
  userInMyGroup,
  goalInMyGroup,
  categoryInMyGroup,
  resolveReadableUserId,
  isUuid,
} from '../accessService';
import type { MemberContext } from '../../types';

const mockQuery = pool.query as jest.Mock;

const me: MemberContext = {
  id: '11111111-1111-4111-8111-111111111111',
  group_id: '22222222-2222-4222-8222-222222222222',
  role: 'member',
};
const OTHER = '33333333-3333-4333-8333-333333333333';

beforeEach(() => mockQuery.mockReset());

describe('isUuid', () => {
  it('accepts uuids and rejects everything else', () => {
    expect(isUuid(OTHER)).toBe(true);
    expect(isUuid('nope')).toBe(false);
    expect(isUuid(undefined)).toBe(false);
  });
});

describe('userInMyGroup', () => {
  it('is true for the member without a query', async () => {
    expect(await userInMyGroup(me, me.id)).toBe(true);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('checks the group in SQL for anyone else', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ '?column?': 1 }] });
    expect(await userInMyGroup(me, OTHER)).toBe(true);
    expect(mockQuery.mock.calls[0][1]).toEqual([OTHER, me.group_id]);
  });

  it('is false for a profile in another group', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    expect(await userInMyGroup(me, OTHER)).toBe(false);
  });

  it('is false for a malformed id without a query', async () => {
    expect(await userInMyGroup(me, 'not-a-uuid')).toBe(false);
    expect(mockQuery).not.toHaveBeenCalled();
  });
});

describe('goalInMyGroup', () => {
  it('is true when the goal owner is in my group', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{}] });
    expect(await goalInMyGroup(me, OTHER)).toBe(true);
    expect(mockQuery.mock.calls[0][1]).toEqual([OTHER, me.group_id]);
  });

  it('is false for another group, and for a malformed id without a query', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    expect(await goalInMyGroup(me, OTHER)).toBe(false);
    mockQuery.mockClear();
    expect(await goalInMyGroup(me, 'x')).toBe(false);
    expect(mockQuery).not.toHaveBeenCalled();
  });
});

describe('categoryInMyGroup', () => {
  it('matches only my own group', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{}] });
    expect(await categoryInMyGroup(me, OTHER)).toBe(true);
    expect(mockQuery.mock.calls[0][1]).toEqual([OTHER, me.group_id]);
    mockQuery.mockResolvedValueOnce({ rows: [] });
    expect(await categoryInMyGroup(me, OTHER)).toBe(false);
  });
});

describe('resolveReadableUserId', () => {
  it('defaults to the member when omitted', async () => {
    expect(await resolveReadableUserId(me, undefined)).toBe(me.id);
    expect(await resolveReadableUserId(me, '')).toBe(me.id);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('returns a teammate in my group', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{}] });
    expect(await resolveReadableUserId(me, OTHER)).toBe(OTHER);
  });

  it('returns null for another group or a non-string', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    expect(await resolveReadableUserId(me, OTHER)).toBeNull();
    expect(await resolveReadableUserId(me, ['a', 'b'])).toBeNull();
  });
});
