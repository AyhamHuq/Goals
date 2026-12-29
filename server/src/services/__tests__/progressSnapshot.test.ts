import { averageByUser, groupGoalProgress } from '../progressSnapshot';

jest.mock('../../db/pool', () => ({ pool: { query: jest.fn() } }));
import { pool } from '../../db/pool';
const mockQuery = pool.query as jest.Mock;

beforeEach(() => mockQuery.mockReset());

const row = (over: Record<string, unknown> = {}) => ({
  id: 'g1',
  user_id: 'u1',
  title: 'Read 300 pages',
  unit: 'pages',
  target_value: '300',
  frequency_type: 'total',
  goal_type: 'accumulation',
  start_value: null,
  start_date: '2026-11-01',
  end_date: '2026-11-30',
  ...over,
});

/** The goals query, then the values query: `logged` is the goal's sum (or latest reading). */
function world(goal: ReturnType<typeof row>, logged: string | null = '150') {
  mockQuery
    .mockResolvedValueOnce({ rows: [goal] })
    .mockResolvedValueOnce({ rows: logged === null ? [] : [{ goal_id: 'g1', total: logged, latest: logged }] });
}

describe('groupGoalProgress', () => {
  it('runs the dashboard progress math as of the given day', async () => {
    world(row());
    const goals = await groupGoalProgress('grp', '2026-11', '2026-11-30');
    expect(mockQuery.mock.calls[0][1]).toEqual(['grp', '2026-11-01', '2026-11-30']);
    expect(mockQuery.mock.calls[1][1]).toEqual([['g1'], '2026-11-30', '2026-11-01']);
    expect(goals).toHaveLength(1);
    expect(goals[0]).toMatchObject({ goal_id: 'g1', user_id: 'u1', title: 'Read 300 pages', percentage: 50 });
  });

  it('caps progress at 100', async () => {
    world(row(), '900');
    const [goal] = await groupGoalProgress('grp', '2026-11', '2026-11-30');
    expect(goal.percentage).toBe(100);
  });

  it('treats a measurement goal with no reading yet as sitting at its start value', async () => {
    world(row({ goal_type: 'measurement', start_value: '192', target_value: '185' }), null);
    const [goal] = await groupGoalProgress('grp', '2026-11', '2026-11-30');
    expect(goal.percentage).toBe(0);
  });
});

describe('averageByUser', () => {
  it('averages each person over their own goals', () => {
    const map = averageByUser([
      { goal_id: 'a', user_id: 'u1', title: '', unit: '', target_value: 1, frequency_type: 'total', percentage: 100 },
      { goal_id: 'b', user_id: 'u1', title: '', unit: '', target_value: 1, frequency_type: 'total', percentage: 50 },
      { goal_id: 'c', user_id: 'u2', title: '', unit: '', target_value: 1, frequency_type: 'total', percentage: 20 },
    ]);
    expect(map.get('u1')).toBe(75);
    expect(map.get('u2')).toBe(20);
    expect(map.get('u3')).toBeUndefined();
  });
});
