jest.mock('../../db/pool', () => ({
  pool: { query: jest.fn() },
}));
jest.mock('../streakService', () => ({ getUserStreak: jest.fn().mockResolvedValue(0) }));

import { pool } from '../../db/pool';
import * as analytics from '../adminAnalyticsService';

const mockQuery = pool.query as jest.Mock;
const GROUP_ID = '223e4567-e89b-12d3-a456-426614174000';
const USER_ID = '123e4567-e89b-12d3-a456-426614174000';
const FROM = '2026-04-01';
const TO = '2026-04-30';

/** Every query the function ran, as [sql, params]. */
function calls(): Array<[string, unknown[]]> {
  return mockQuery.mock.calls.map(c => [c[0] as string, (c[1] ?? []) as unknown[]]);
}

/** Group scoping means the SQL filters on users.group_id with a bound param, not string-built. */
function expectAllScoped(groupId: string | null) {
  expect(mockQuery).toHaveBeenCalled();
  for (const [sql, params] of calls()) {
    expect(sql).toMatch(/group_id = \$\d+::uuid/);
    expect(params).toContain(groupId);
    expect(sql).not.toContain(GROUP_ID); // never interpolated
  }
}

beforeEach(() => {
  mockQuery.mockReset();
  mockQuery.mockResolvedValue({ rows: [] });
});

describe('getOverview', () => {
  const rows = () => {
    mockQuery.mockResolvedValue({
      rows: [{ total_users: '2', total_goals: '3', total_entries: '4', total_likes: '5', count: '1', total: '0', completed: '0' }],
    });
  };

  it('scopes every query to the group', async () => {
    rows();
    await analytics.getOverview(FROM, TO, GROUP_ID);
    expectAllScoped(GROUP_ID);
  });

  it('is global (null group param) when no group is given', async () => {
    rows();
    await analytics.getOverview(FROM, TO);
    expectAllScoped(null);
  });
});

describe('getTrends', () => {
  it('scopes to the group', async () => {
    await analytics.getTrends(FROM, TO, 'day', GROUP_ID);
    expectAllScoped(GROUP_ID);
    expect(calls()[0][1]).toEqual([FROM, TO, '1 day', 'day', GROUP_ID]);
  });

  it('is global when no group is given', async () => {
    await analytics.getTrends(FROM, TO, 'week');
    expectAllScoped(null);
  });
});

describe('getHeatmap', () => {
  it('scopes the all-users heatmap to the group', async () => {
    await analytics.getHeatmap(2026, undefined, GROUP_ID);
    expectAllScoped(GROUP_ID);
  });

  it('scopes a single-user heatmap to the group too', async () => {
    await analytics.getHeatmap(2026, USER_ID, GROUP_ID);
    expectAllScoped(GROUP_ID);
    expect(calls()[0][1]).toContain(USER_ID);
  });

  it('is global when no group is given', async () => {
    await analytics.getHeatmap(2026);
    expectAllScoped(null);
  });
});

describe('getUsers', () => {
  const userRow = {
    id: USER_ID, display_name: 'Alice', avatar_color: '#fff', last_active_at: null,
    created_at: '2026-01-01', push_reminders_enabled: false, claimed: true,
    goals_count: '1', entries_count: '2', likes_given: '0', likes_received: '0',
    period_count: '1', group_id: GROUP_ID, group_name: 'Our Family',
  };

  it('restricts the list to the group and returns group name', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [userRow] }).mockResolvedValue({ rows: [{ avg_completion: '50' }] });
    const users = await analytics.getUsers(FROM, TO, GROUP_ID);
    const [sql, params] = calls()[0];
    expect(sql).toMatch(/u\.group_id = \$3::uuid/);
    expect(params).toEqual([FROM, TO, GROUP_ID]);
    expect(users[0]).toMatchObject({ id: USER_ID, group_id: GROUP_ID, group_name: 'Our Family' });
  });

  it('is global when no group is given', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await analytics.getUsers(FROM, TO);
    expect(calls()[0][1]).toEqual([FROM, TO, null]);
  });
});

describe('getUserDetail', () => {
  it('returns null when the user is not in the selected group', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const res = await analytics.getUserDetail(USER_ID, FROM, TO, GROUP_ID);
    expect(res).toBeNull();
    const [sql, params] = calls()[0];
    expect(sql).toMatch(/group_id = \$2::uuid/);
    expect(params).toEqual([USER_ID, GROUP_ID]);
  });

  it('includes the group name', async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: USER_ID, display_name: 'A', avatar_color: '#fff', last_active_at: null,
          created_at: 'x', push_reminders_enabled: false, reminder_hour: 20,
          group_id: GROUP_ID, group_name: 'Our Family' }],
      })
      .mockImplementation(async (sql: string) =>
        ({ rows: sql.includes('push_subscriptions') ? [{ count: '0' }] : [] }));
    const res = await analytics.getUserDetail(USER_ID, FROM, TO);
    expect(calls()[0][1]).toEqual([USER_ID, null]);
    expect(res?.user).toMatchObject({ group_id: GROUP_ID, group_name: 'Our Family' });
  });
});

describe('getGoalDetail', () => {
  it('filters by group and includes the group name', async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 'g', title: 't', period_key: '2026-04', target_value: 1, unit: 'x',
          frequency_type: 'monthly', goal_type: 'accumulation', category_name: null,
          user_display_name: 'A', user_id: USER_ID, created_at: 'x', group_id: GROUP_ID, group_name: 'Our Family' }],
      })
      .mockResolvedValue({ rows: [] });
    const res = await analytics.getGoalDetail('goal-1', GROUP_ID);
    const [sql, params] = calls()[0];
    expect(sql).toMatch(/group_id = \$2::uuid/);
    expect(params).toEqual(['goal-1', GROUP_ID]);
    expect(res?.goal).toMatchObject({ group_id: GROUP_ID, group_name: 'Our Family' });
  });

  it('returns null when the goal is outside the group', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    expect(await analytics.getGoalDetail('goal-1', GROUP_ID)).toBeNull();
  });

  it('is global when no group is given', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await analytics.getGoalDetail('goal-1');
    expect(calls()[0][1]).toEqual(['goal-1', null]);
  });
});

describe('getEngagement', () => {
  it('scopes every query to the group', async () => {
    await analytics.getEngagement(FROM, TO, GROUP_ID);
    expect(mockQuery).toHaveBeenCalledTimes(5);
    expectAllScoped(GROUP_ID);
  });

  it('is global when no group is given', async () => {
    await analytics.getEngagement(FROM, TO);
    expectAllScoped(null);
  });
});

describe('getNotificationStats', () => {
  const stats = () => mockQuery
    .mockResolvedValueOnce({ rows: [{ users_with_subs: '1', total_subs: '2', reminders_enabled: '3' }] })
    .mockResolvedValueOnce({ rows: [] });

  it('scopes subscriptions, reminders and the recent log to the group', async () => {
    stats();
    await analytics.getNotificationStats(GROUP_ID);
    expectAllScoped(GROUP_ID);
  });

  it('is global when no group is given', async () => {
    stats();
    await analytics.getNotificationStats();
    expectAllScoped(null);
  });
});
