import { resolveRange, sameDayLastMonth } from '../insightsService';

jest.mock('../../db/pool', () => ({ pool: { query: jest.fn() } }));
jest.mock('../../config', () => ({ config: { timezone: 'America/New_York' } }));

describe('resolveRange', () => {
  const today = '2026-12-17';

  it('week: the last 7 days, compared with the 7 before', () => {
    expect(resolveRange('week', today, '2026-01-01')).toEqual({
      key: 'week',
      from: '2026-12-11',
      to: '2026-12-17',
      prev: { from: '2026-12-04', to: '2026-12-10' },
    });
  });

  it('month: 1st to today, compared with last month up to the same day', () => {
    expect(resolveRange('month', today, '2026-01-01')).toMatchObject({
      from: '2026-12-01',
      to: '2026-12-17',
      prev: { from: '2026-11-01', to: '2026-11-17' },
    });
  });

  it('month: clamps the comparison to the end of a shorter previous month', () => {
    expect(resolveRange('month', '2026-03-31', '2026-01-01').prev).toEqual({ from: '2026-02-01', to: '2026-02-28' });
  });

  it('quarter: from the first of the month two back, compared with the same number of days before', () => {
    const r = resolveRange('quarter', today, '2026-01-01');
    expect(r.from).toBe('2026-10-01');
    expect(r.prev).toEqual({ from: '2026-07-15', to: '2026-09-30' });
  });

  it('all: from when the group started, no comparison', () => {
    expect(resolveRange('all', today, '2026-02-03')).toEqual({ key: 'all', from: '2026-02-03', to: today, prev: null });
  });

  it('all: never starts after today', () => {
    expect(resolveRange('all', today, '2027-01-01').from).toBe(today);
  });
});

describe('sameDayLastMonth', () => {
  it('keeps the day of the month', () => expect(sameDayLastMonth('2026-12-17')).toBe('2026-11-17'));
  it('clamps to the end of a shorter month', () => expect(sameDayLastMonth('2026-03-31')).toBe('2026-02-28'));
  it('crosses a year boundary', () => expect(sameDayLastMonth('2027-01-05')).toBe('2026-12-05'));
});
