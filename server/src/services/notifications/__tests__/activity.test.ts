const mockQuery = jest.fn();
jest.mock('../../../db/pool', () => ({ pool: { query: (...args: unknown[]) => mockQuery(...args) } }));

import { LAPSE_AFTER_DAYS, daysQuiet, lastActiveDate } from '../activity';

describe('activity', () => {
  it('daysQuiet counts whole days since the last active day', () => {
    expect(daysQuiet('2026-12-06', '2026-12-06')).toBe(0);
    expect(daysQuiet('2026-12-03', '2026-12-06')).toBe(LAPSE_AFTER_DAYS);
    expect(daysQuiet('2026-11-29', '2026-12-06')).toBe(7);
  });

  it('daysQuiet is null for a member who never logged, and never negative', () => {
    expect(daysQuiet(null, '2026-12-06')).toBeNull();
    expect(daysQuiet('2026-12-07', '2026-12-06')).toBe(0); // a backdated-forward entry
  });

  it('lastActiveDate reads the later of the last log and the last close-out', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ last: '2026-12-04' }] }).mockResolvedValueOnce({ rows: [{ last: null }] });
    await expect(lastActiveDate('u1', '2026-12-06')).resolves.toBe('2026-12-04');
    await expect(lastActiveDate('u2', '2026-12-06')).resolves.toBeNull();
    expect(mockQuery.mock.calls[0][0]).toMatch(/GREATEST/);
    expect(mockQuery.mock.calls[0][1]).toEqual(['u1', '2026-12-06']);
  });
});
