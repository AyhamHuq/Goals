import { getPersonalDashboard } from '../dashboardService';

jest.mock('../../db/pool', () => ({
  pool: { query: jest.fn() },
}));

jest.mock('../challengeService', () => ({
  getActiveChallenge: jest.fn().mockResolvedValue(null),
}));

import { pool } from '../../db/pool';
const mockQuery = pool.query as jest.Mock;

// The routes pass `reference_date` as UTC midnight. In a server timezone behind UTC (production
// runs on America/New_York) that instant is the evening before, so pace must count calendar days,
// not elapsed 24-hour spans, or every day's pace is one day behind.
const USER_ID = '123e4567-e89b-12d3-a456-426614174000';
const originalTz = process.env.TZ;

beforeAll(() => {
  process.env.TZ = 'America/New_York';
});

afterAll(() => {
  if (originalTz === undefined) delete process.env.TZ;
  else process.env.TZ = originalTz;
});

beforeEach(() => {
  mockQuery.mockReset();
});

function mockOneTotalGoal() {
  mockQuery
    .mockResolvedValueOnce({
      rows: [{ id: 'goal-1', title: 'Read', frequency_type: 'total', target_value: '31.00', unit: 'books', cat_id: null, cat_name: null, start_date: '2026-12-01', end_date: '2026-12-31' }],
    })
    .mockResolvedValueOnce({ rows: [] }) // values: nothing logged
    .mockResolvedValueOnce({ rows: [] }) // recent entries
    .mockResolvedValueOnce({ rows: [] }) // day entries
    .mockResolvedValueOnce({ rows: [] }) // likes
    .mockResolvedValueOnce({ rows: [] }) // streak
    .mockResolvedValueOnce({ rows: [] }) // day_completed
    .mockResolvedValueOnce({ rows: [{ group_id: 'g' }] }); // user group_id
}

describe('getPersonalDashboard pace in a timezone behind UTC', () => {
  it.each([
    ['2026-12-01', 1],
    ['2026-12-02', 2],
    ['2026-12-15', 15],
    ['2026-12-31', 31],
  ])('counts %s as day %i of the month', async (day, elapsed) => {
    mockOneTotalGoal();

    const result = await getPersonalDashboard(USER_ID, '2026-12', new Date(`${day}T00:00:00Z`));

    expect(result.selected_day).toBe(day);
    expect(result.days_elapsed).toBe(elapsed);
    // 31 books over 31 days: expected is one book per elapsed day
    expect(result.goals[0].expected_value).toBe(elapsed);
  });

  it('moves the pace forward each day', async () => {
    const expected: (number | null)[] = [];
    for (const day of ['2026-12-01', '2026-12-02', '2026-12-03']) {
      mockOneTotalGoal();
      const result = await getPersonalDashboard(USER_ID, '2026-12', new Date(`${day}T00:00:00Z`));
      expected.push(result.goals[0].expected_value);
    }
    expect(expected).toEqual([1, 2, 3]);
  });
});
