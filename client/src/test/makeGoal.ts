import type { GoalWithProgress, ProgressEntry } from '../types';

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

/** An entry logged as a change: "500 calories down". */
export const changeEntry = (logged_value: number, over: Partial<ProgressEntry> = {}): ProgressEntry => ({
  id: 'e1', goal_id: 'g1', value: 179.8571, logged_for: '2027-01-04', note: null, logged_unit: 'calories', logged_value,
  is_change: true, created_at: '2027-01-04T20:00:00Z', updated_at: '', ...over,
});

/** An entry logged as a reading. */
export const readingEntry = (value: number, over: Partial<ProgressEntry> = {}): ProgressEntry => ({
  ...changeEntry(0), id: 'e2', value, logged_unit: null, logged_value: null, is_change: false, ...over,
});

/** 180 pounds down to 176.6 in January, up to 177.6 before Ramadan, then down to 172.6, logged in calories. */
export function makeWeightGoal(overrides: Partial<GoalWithProgress> = {}): GoalWithProgress & { id: string } {
  return makeGoal({
    title: 'Cut for Ramadan',
    goal_type: 'measurement',
    unit: 'pounds',
    category_id: 'c1',
    category: {
      id: 'c1',
      name: 'Weight Loss',
      units: [
        { id: 'u1', name: 'pounds', to_base: 1, is_main: true, sort_order: 0 },
        { id: 'u2', name: 'calories', to_base: 0.0002857142857, is_main: false, sort_order: 1 },
      ],
    },
    start_date: '2027-01-01',
    end_date: '2027-03-08',
    start_value: 180,
    target_value: 172.6,
    current_value: 179.7,
    expected_value: 179.5613,
    on_track: false,
    percentage: 3,
    schedule: {
      front_load: 0, weekdays: null, month_amounts: null, days_off: [],
      phases: [{ until: '2027-01-31', reading: 176.6 }, { until: '2027-02-07', reading: 177.6 }],
    },
    recent_entries: [changeEntry(-500)],
    ...overrides,
  });
}
