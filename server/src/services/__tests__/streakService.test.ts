import { getUserStreak } from '../streakService';

jest.mock('../../db/pool', () => ({
  pool: { query: jest.fn() },
}));

import { pool } from '../../db/pool';
const mockQuery = pool.query as jest.Mock;

beforeEach(() => {
  mockQuery.mockReset();
});

const USER_ID = '123e4567-e89b-12d3-a456-426614174000';

describe('getUserStreak', () => {
  it('reads both progress entries and close-outs, bounded by the reference date', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await getUserStreak(USER_ID, new Date('2026-04-10'));
    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toContain('progress_entries');
    expect(sql).toContain('daily_completions');
    expect(sql).toContain('UNION');
    expect(params).toEqual([USER_ID, '2026-04-10']);
  });

  it('returns 0 when user has no active days', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const result = await getUserStreak(USER_ID);
    expect(result).toBe(0);
  });

  it('returns 1 when user was only active today', async () => {
    const ref = new Date('2026-04-10');
    mockQuery.mockResolvedValueOnce({
      rows: [{ completed_date: '2026-04-10' }],
    });
    const result = await getUserStreak(USER_ID, ref);
    expect(result).toBe(1);
  });

  it('returns N for N consecutive days ending today', async () => {
    const ref = new Date('2026-04-10');
    mockQuery.mockResolvedValueOnce({
      rows: [
        { completed_date: '2026-04-10' },
        { completed_date: '2026-04-09' },
        { completed_date: '2026-04-08' },
        { completed_date: '2026-04-07' },
      ],
    });
    const result = await getUserStreak(USER_ID, ref);
    expect(result).toBe(4);
  });

  it('breaks streak when there is a gap', async () => {
    const ref = new Date('2026-04-10');
    mockQuery.mockResolvedValueOnce({
      rows: [
        { completed_date: '2026-04-10' },
        { completed_date: '2026-04-09' },
        // gap: missing 2026-04-08
        { completed_date: '2026-04-07' },
        { completed_date: '2026-04-06' },
      ],
    });
    const result = await getUserStreak(USER_ID, ref);
    expect(result).toBe(2);
  });

  it('still counts streak if user was active yesterday but not yet today (grace period)', async () => {
    const ref = new Date('2026-04-10');
    mockQuery.mockResolvedValueOnce({
      rows: [
        { completed_date: '2026-04-09' },
        { completed_date: '2026-04-08' },
        { completed_date: '2026-04-07' },
      ],
    });
    const result = await getUserStreak(USER_ID, ref);
    expect(result).toBe(3);
  });

  it('returns 0 if last active day was 2+ days ago', async () => {
    const ref = new Date('2026-04-10');
    mockQuery.mockResolvedValueOnce({
      rows: [
        { completed_date: '2026-04-08' },
        { completed_date: '2026-04-07' },
      ],
    });
    const result = await getUserStreak(USER_ID, ref);
    expect(result).toBe(0);
  });

  it('a retroactive log or close-out repairs the streak', async () => {
    // User missed Apr 8 but went back and logged or closed it out
    const ref = new Date('2026-04-10');
    mockQuery.mockResolvedValueOnce({
      rows: [
        { completed_date: '2026-04-10' },
        { completed_date: '2026-04-09' },
        { completed_date: '2026-04-08' }, // retroactively filled in
        { completed_date: '2026-04-07' },
      ],
    });
    const result = await getUserStreak(USER_ID, ref);
    expect(result).toBe(4);
  });
});
