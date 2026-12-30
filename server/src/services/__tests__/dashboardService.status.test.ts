import { getPersonalDashboard, getGroupDashboard } from '../dashboardService';

jest.mock('../../db/pool', () => ({
  pool: { query: jest.fn() },
}));

jest.mock('../challengeService', () => ({
  getActiveChallenge: jest.fn().mockResolvedValue(null),
}));

import { pool } from '../../db/pool';
const mockQuery = pool.query as jest.Mock;

beforeEach(() => {
  mockQuery.mockReset();
});

const PERIOD = '2026-04';
const REF_DATE = new Date('2026-04-10T12:00:00Z');
const USER_ID = '123e4567-e89b-12d3-a456-426614174000';
const GROUP_ID = '223e4567-e89b-12d3-a456-426614174000';

describe('goal approval status', () => {
  const base = {
    title: 'Swim',
    frequency_type: 'total',
    goal_type: 'accumulation',
    target_value: '40.00',
    unit: 'laps',
    cat_id: 'cat-1',
    cat_name: 'Swimming',
    cat_units: [],
    start_date: '2026-04-01',
    end_date: '2026-04-30',
  };

  /** Answers the goals query with `rows`, and every other query with no rows (nothing logged). */
  function dashboardOf(rows: Record<string, unknown>[]) {
    mockQuery.mockResolvedValueOnce({ rows }).mockResolvedValue({ rows: [] });
    return getPersonalDashboard(USER_ID, PERIOD, REF_DATE);
  }

  it('active goals carry status active and no reason, note or decision', async () => {
    const result = await dashboardOf([
      { ...base, id: 'g1', status: 'active', cat_status: 'approved' },
    ]);
    expect(result.goals[0]).toMatchObject({
      status: 'active',
      status_reason: null,
      status_note: null,
      status_decided_by: null,
      status_decided_at: null,
    });
  });

  it('treats a row without a status as active', async () => {
    const result = await dashboardOf([{ ...base, id: 'g1' }]);
    expect(result.goals[0].status).toBe('active');
  });

  it('a goal waiting on a pending type says new_type and lists the type units', async () => {
    const result = await dashboardOf([
      {
        ...base,
        id: 'g1',
        status: 'pending',
        cat_status: 'pending',
        cat_units: [{ id: 'u-1', name: 'laps', to_base: '1', is_main: true, sort_order: 0 }],
      },
    ]);
    const goal = result.goals[0];
    expect(goal).toMatchObject({ status: 'pending', status_reason: 'new_type', status_note: null });
    expect(goal.category).toEqual({
      id: 'cat-1',
      name: 'Swimming',
      units: [{ id: 'u-1', name: 'laps', to_base: 1, is_main: true, sort_order: 0 }],
    });
  });

  it('a goal waiting on a pending unit of an approved type says new_unit', async () => {
    const result = await dashboardOf([
      { ...base, id: 'g1', status: 'pending', cat_status: 'approved' },
    ]);
    expect(result.goals[0]).toMatchObject({ status: 'pending', status_reason: 'new_unit' });
  });

  it('a goal on a rejected type carries the type decision', async () => {
    const decidedAt = new Date('2026-04-09T08:30:00Z');
    const result = await dashboardOf([
      {
        ...base,
        id: 'g1',
        status: 'rejected',
        cat_status: 'rejected',
        cat_note: 'Use Fitness',
        cat_decided_at: decidedAt,
        cat_decided_by: 'Omar',
        unit_note: 'ignored',
        unit_decided_at: null,
        unit_decided_by: 'Someone else',
      },
    ]);
    expect(result.goals[0]).toMatchObject({
      status: 'rejected',
      status_reason: 'new_type',
      status_note: 'Use Fitness',
      status_decided_by: 'Omar',
      status_decided_at: decidedAt.toISOString(),
    });
  });

  it('a goal on a rejected unit of an approved type carries the unit decision', async () => {
    const result = await dashboardOf([
      {
        ...base,
        id: 'g1',
        status: 'rejected',
        cat_status: 'approved',
        cat_note: null,
        cat_decided_at: null,
        cat_decided_by: null,
        unit_note: 'Pages are enough',
        unit_decided_at: '2026-04-09T08:30:00.000Z',
        unit_decided_by: 'Omar',
      },
    ]);
    expect(result.goals[0]).toMatchObject({
      status: 'rejected',
      status_reason: 'new_unit',
      status_note: 'Pages are enough',
      status_decided_by: 'Omar',
      status_decided_at: '2026-04-09T08:30:00.000Z',
    });
  });

  it('a rejection without a note has a null note', async () => {
    const result = await dashboardOf([
      {
        ...base,
        id: 'g1',
        status: 'rejected',
        cat_status: 'rejected',
        cat_note: null,
        cat_decided_by: 'Omar',
        cat_decided_at: null,
      },
    ]);
    expect(result.goals[0]).toMatchObject({
      status_note: null,
      status_decided_by: 'Omar',
      status_decided_at: null,
    });
  });

  it("lists a not-approved type's own units, but only approved units of approved types", async () => {
    await dashboardOf([]);
    const sql = String(mockQuery.mock.calls[0][0]);
    expect(sql).toMatch(/cu\.status = 'approved'/);
    expect(sql).toMatch(/cx\.status <> 'approved'/);
  });

  it('reads all of my goals, but only the active ones with activeOnly', async () => {
    await dashboardOf([]);
    expect(String(mockQuery.mock.calls[0][0])).not.toMatch(/g\.status = 'active'/);

    mockQuery.mockReset();
    mockQuery.mockResolvedValue({ rows: [] });
    await getPersonalDashboard(USER_ID, PERIOD, REF_DATE, { activeOnly: true });
    expect(String(mockQuery.mock.calls[0][0])).toMatch(/g\.status = 'active'/);
  });

  it('group dashboard only includes active goals', async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 'user-1', display_name: 'Alice', avatar_color: '#1976d2' }],
      })
      .mockResolvedValue({ rows: [] });
    await getGroupDashboard(GROUP_ID, PERIOD, REF_DATE);
    expect(String(mockQuery.mock.calls[1][0])).toMatch(/g\.status = 'active'/);
  });
});

describe('measurement goal without a start_value (type switched to measurement in review)', () => {
  const row = {
    id: 'goal-m',
    title: 'Waist',
    frequency_type: 'total',
    goal_type: 'measurement',
    target_value: '80.00',
    start_value: null,
    unit: 'cm',
    cat_id: null,
    cat_name: null,
    start_date: '2026-04-01',
    end_date: '2026-04-30',
  };

  it('personal dashboard shows no progress yet instead of NaN or a false off-track', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [row] }).mockResolvedValue({ rows: [] }); // no entries
    const goal = (await getPersonalDashboard(USER_ID, PERIOD, REF_DATE)).goals[0];
    expect(goal.start_value).toBeNull();
    expect(goal.percentage).toBe(0);
    expect(goal.expected_value).toBeNull();
    expect(goal.on_track).toBeNull();
    expect(Number.isNaN(goal.current_value)).toBe(false);
  });

  it('personal dashboard stays neutral even when an entry exists', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [row] })
      .mockResolvedValueOnce({ rows: [{ goal_id: 'goal-m', latest: '90.00' }] }) // values
      .mockResolvedValue({ rows: [] });
    const goal = (await getPersonalDashboard(USER_ID, PERIOD, REF_DATE)).goals[0];
    expect(goal.current_value).toBe(90);
    expect(goal.percentage).toBe(0);
    expect(goal.on_track).toBeNull();
    expect(goal.expected_value).toBeNull();
  });

  it('group dashboard copes with a null start and a null current value', async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 'user-1', display_name: 'Alice', avatar_color: '#1976d2' }],
      })
      .mockResolvedValueOnce({ rows: [{ ...row, user_id: 'user-1' }] })
      .mockResolvedValue({ rows: [] });
    const goal = (await getGroupDashboard(GROUP_ID, PERIOD, REF_DATE)).users[0].goals[0];
    expect(goal.current_value).toBe(80);
    expect(goal.percentage).toBe(0);
    expect(goal.on_track).toBeNull();
  });
});
