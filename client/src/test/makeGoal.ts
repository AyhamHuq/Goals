import type { GoalWithProgress } from '../types';

/** The last day of a YYYY-MM month, as YYYY-MM-DD. */
const monthEnd = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};

/**
 * A dashboard goal for tests. Without dates of its own it is a goal for the month in `period_key`;
 * pass start_date and end_date for a longer one.
 */
export function makeGoal(overrides: Partial<GoalWithProgress> = {}): GoalWithProgress & { id: string } {
  const month = overrides.period_key ?? overrides.start_date?.slice(0, 7) ?? '2026-11';
  return {
    id: 'g1',
    user_id: 'u1',
    category_id: null,
    period_key: month,
    start_date: `${month}-01`,
    end_date: monthEnd(month),
    schedule: null,
    season: null,
    big_goal: null,
    month: null,
    title: 'Read 300 pages',
    category: null,
    target_value: 300,
    unit: 'pages',
    frequency_type: 'total',
    goal_type: 'accumulation',
    start_value: null,
    status: 'active',
    status_reason: null,
    status_note: null,
    status_decided_by: null,
    status_decided_at: null,
    current_value: 182,
    expected_value: 170,
    percentage: 60.67,
    on_track: true,
    recent_entries: [],
    day_entries: [],
    day_entry_count: 0,
    like_count: 0,
    liked_by: [],
    ...overrides,
  };
}
