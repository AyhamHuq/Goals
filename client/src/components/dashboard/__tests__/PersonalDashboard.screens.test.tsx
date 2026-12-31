import React from 'react';
import { makeGoal as baseGoal } from '../../../test/makeGoal';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import type { GoalWithProgress, PersonalDashboardResponse } from '../../../types';

vi.mock('../../../hooks/useCategories', () => ({ useCategories: () => ({ data: [] }) }));
const dashboardQuery = vi.fn();
const carryOver = vi.fn();
vi.mock('../../../hooks/useSeasons', () => ({ useSeasons: () => ({ data: [] }) }));
vi.mock('../../../hooks/useDashboard', () => ({
  usePersonalDashboard: () => dashboardQuery(),
  useGroupDashboard: () => ({ data: { users: [] } }),
}));
vi.mock('../../../hooks/useHistory', () => ({
  useHistoryDetail: (userId?: string, periodKey?: string) => ({
    data: userId && periodKey ? { goals: [lastMonthGoal] } : undefined,
    isLoading: false,
  }),
}));
vi.mock('../../../hooks/useDailyCompletions', () => ({
  useMarkDayComplete: () => ({ mutate: vi.fn(), isPending: false }),
  useUnmarkDayComplete: () => ({ mutate: vi.fn(), isPending: false }),
  useDayCompletions: () => ({ data: [] }),
}));
vi.mock('../../../hooks/useGoals', () => ({
  useUpdateGoal: () => ({ mutate: vi.fn(), isPending: false }),
  useCarryOver: () => ({ mutate: carryOver, isPending: false }),
}));
vi.mock('../../../context/UserContext', () => ({
  useUserContext: () => ({ selectedUser: { id: 'me', group_id: 'grp', display_name: 'Omar', avatar_color: '#000' } }),
}));
const period = { selectedDay: '2026-12-17', isCurrentPeriod: true, isToday: true, isFuture: false };
const goToToday = vi.fn();
vi.mock('../../../context/PeriodContext', () => ({
  usePeriodContext: () => ({ ...period, setSelectedDay: vi.fn(), goToToday, periodKey: period.selectedDay.slice(0, 7) }),
}));
vi.mock('../../Toast', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('../../shell/shell', () => ({
  useIsDesktop: () => false,
  useShell: () => ({ openNewGoal: vi.fn(), openProfile: vi.fn(), openNotifications: vi.fn() }),
}));
// Not what is under test
vi.mock('../GoalCard', () => ({ default: ({ goal }: { goal: { title: string } }) => <div>{`card:${goal.title}`}</div> }));
vi.mock('../WeekStrip', () => ({ default: () => null }));
vi.mock('../../bigGoals/BigGoalsStrip', () => ({ default: () => null }));
vi.mock('../MonthSummary', () => ({ MonthSummaryCard: () => null, MonthSummaryTiles: () => null }));
vi.mock('../../progress/GoalDetail', () => ({ default: () => null }));
vi.mock('../../progress/ProgressLogDialog', () => ({ default: () => null }));

import PersonalDashboard from '../PersonalDashboard';

function goal(over: Partial<GoalWithProgress> = {}): GoalWithProgress {
  return baseGoal({
    id: 'g',
    user_id: 'me',
    category_id: 'c1',
    period_key: '2026-12',
    title: 'Read',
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
    current_value: 100,
    expected_value: 150,
    percentage: 33,
    on_track: false,
    recent_entries: [],
    day_entries: [],
    day_entry_count: 0,
    like_count: 0,
    liked_by: [],
    ...over,
  });
}
const lastMonthGoal = goal({ id: 'nov', period_key: '2026-11', title: 'Read in Nov', percentage: 100, current_value: 300 });

function dashboard(over: Partial<PersonalDashboardResponse> = {}) {
  return {
    data: {
      period_key: '2026-12',
      days_in_month: 31,
      days_elapsed: 17,
      weeks_elapsed: 2.4,
      streak: 0,
      day_completed: false,
      selected_day: '2026-12-17',
      last_logged_on: '2026-12-16',
      goals: [goal()],
      upcoming: [],
      ended: [],
      active_challenge: null,
      ...over,
    } as PersonalDashboardResponse,
    isLoading: false,
    isError: false,
  };
}

const renderToday = (url = '/dashboard') =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <PersonalDashboard />
    </MemoryRouter>,
  );

beforeEach(() => {
  localStorage.clear();
  Object.assign(period, { selectedDay: '2026-12-17', isCurrentPeriod: true, isToday: true, isFuture: false });
  goToToday.mockReset();
  carryOver.mockReset();
});

describe('Today with the Welcome back and New month screens', () => {
  it('shows Today as usual for someone who logged yesterday', () => {
    dashboardQuery.mockReturnValue(dashboard());
    renderToday();
    expect(screen.getByText('card:Read')).toBeInTheDocument();
    expect(screen.queryByText(/Welcome back/)).not.toBeInTheDocument();
  });

  it('shows Welcome back first after a lapse, and "Keep my plan" goes to Today for good', async () => {
    dashboardQuery.mockReturnValue(dashboard({ last_logged_on: '2026-12-10' }));
    renderToday();
    expect(screen.getByRole('heading', { name: 'Welcome back, Omar.' })).toBeInTheDocument();
    expect(screen.queryByText('card:Read')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Keep my plan, go to Today' }));
    expect(screen.getByText('card:Read')).toBeInTheDocument();
  });

  it('keeps a long goal that ended with last month on Today for a few days', () => {
    const ran = goal({ id: 'long', title: 'Khatm', start_date: '2026-09-01', end_date: '2026-11-30', percentage: 90 });
    dashboardQuery.mockReturnValue(dashboard({ just_ended: [ran] }));
    renderToday();
    expect(within(screen.getByRole('region', { name: 'Recently ended' })).getByText('Khatm')).toBeInTheDocument();
  });

  it('does not call it the first goal for someone who has logged before', () => {
    dashboardQuery.mockReturnValue(dashboard({ goals: [] }));
    const { unmount } = renderToday();
    expect(screen.getByText('No goals for December yet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create your first goal' })).not.toBeInTheDocument();
    unmount();
    dashboardQuery.mockReturnValue(dashboard({ goals: [], last_logged_on: null }));
    renderToday();
    expect(screen.getByRole('button', { name: 'Create your first goal' })).toBeInTheDocument();
  });

  it('does not get in the way of a notification deep link', () => {
    dashboardQuery.mockReturnValue(dashboard({ last_logged_on: '2026-12-10' }));
    renderToday('/dashboard?log=g&amount=5');
    expect(screen.getByText('card:Read')).toBeInTheDocument();
  });

  it('shows New month on day 2 when the month has no goals and last month had some', async () => {
    period.selectedDay = '2026-12-02';
    dashboardQuery.mockReturnValue(dashboard({ goals: [], days_elapsed: 2, selected_day: '2026-12-02', last_logged_on: '2026-12-01' }));
    renderToday();
    expect(screen.getByRole('heading', { name: "New month. Set December's goals." })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(screen.queryByRole('heading', { name: /New month/ })).not.toBeInTheDocument();
    expect(screen.getByText('No goals for December yet')).toBeInTheDocument();
  });

  it('shows no New month screen once the month has a goal', () => {
    period.selectedDay = '2026-12-02';
    dashboardQuery.mockReturnValue(dashboard({ days_elapsed: 2, selected_day: '2026-12-02', last_logged_on: '2026-12-01' }));
    renderToday();
    expect(screen.queryByRole('heading', { name: /New month/ })).not.toBeInTheDocument();
    expect(screen.getByText('card:Read')).toBeInTheDocument();
  });

  // Day 7, nothing logged since November 30: a lapse, but the member is setting up the new month
  const newMonthAfterALapse = (goals: GoalWithProgress[] = []) =>
    dashboard({ goals, days_elapsed: 7, selected_day: '2026-12-07', last_logged_on: '2026-11-30' });

  it('goes to Today after carrying last month over, not to Welcome back for goals made a moment ago', async () => {
    period.selectedDay = '2026-12-07';
    dashboardQuery.mockReturnValue(newMonthAfterALapse());
    carryOver.mockImplementation((_picks: unknown, opts: { onSuccess?: () => void }) => {
      dashboardQuery.mockReturnValue(newMonthAfterALapse([goal({ current_value: 0, percentage: 0 })]));
      opts.onSuccess?.();
    });
    renderToday();

    await userEvent.click(screen.getByRole('button', { name: /Start December with/ }));
    expect(screen.queryByRole('heading', { name: /Welcome back/ })).not.toBeInTheDocument();
    expect(screen.getByText('card:Read')).toBeInTheDocument();
  });

  it('keeps New month up after a first goal is added from it, and "Not now" skips Welcome back too', async () => {
    period.selectedDay = '2026-12-07';
    dashboardQuery.mockReturnValue(newMonthAfterALapse());
    const { rerender } = renderToday();
    expect(screen.getByRole('heading', { name: "New month. Set December's goals." })).toBeInTheDocument();

    dashboardQuery.mockReturnValue(newMonthAfterALapse([goal({ id: 'walk', title: 'Walk', category_id: 'c2', current_value: 0 })]));
    rerender(
      <MemoryRouter initialEntries={['/dashboard']}>
        <PersonalDashboard />
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { name: "New month. Set December's goals." })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(screen.queryByRole('heading', { name: /Welcome back/ })).not.toBeInTheDocument();
    expect(screen.getByText('card:Walk')).toBeInTheDocument();
  });
});

describe('Today with goals that are not running', () => {
  const later = goal({ id: 'later', title: 'Cycle 200 miles', start_date: '2027-01-05', end_date: '2027-02-28' });
  const done = goal({ id: 'done', title: 'Swim 40 laps', percentage: 100, start_date: '2026-12-01', end_date: '2026-12-05' });
  const short = goal({ id: 'short', title: 'Walk', percentage: 62, start_date: '2026-12-01', end_date: '2026-12-10' });

  it('lists what is coming up and what ended this month', () => {
    dashboardQuery.mockReturnValue(dashboard({ upcoming: [later], ended: [short, done] }));
    renderToday();
    const coming = screen.getByRole('region', { name: 'Coming up' });
    expect(within(coming).getByText('Cycle 200 miles')).toBeInTheDocument();
    expect(within(coming).getByText('January 5 to February 28')).toBeInTheDocument();
    expect(within(coming).getByText('In 19 days')).toBeInTheDocument();

    const ended = screen.getByRole('region', { name: 'Ended this month' });
    expect(within(ended).getByText('ended December 5')).toBeInTheDocument();
    expect(within(ended).getByText('Done')).toBeInTheDocument();
    expect(within(ended).getByText('62%')).toBeInTheDocument();
  });

  it('shows neither list when there is nothing in it', () => {
    dashboardQuery.mockReturnValue(dashboard());
    renderToday();
    expect(screen.queryByRole('region', { name: 'Coming up' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Ended this month' })).not.toBeInTheDocument();
  });

  it('keeps upcoming goals in view when nothing is running', () => {
    dashboardQuery.mockReturnValue(dashboard({ goals: [], upcoming: [later] }));
    renderToday();
    expect(screen.getByRole('heading', { name: 'No goals running today' })).toBeInTheDocument();
    expect(screen.getByText('Cycle 200 miles')).toBeInTheDocument();
  });

  it.each(['later', 'done'])('opens the %s goal from its row or a link', async (id) => {
    dashboardQuery.mockReturnValue(dashboard({ upcoming: [later], ended: [done] }));
    renderToday();
    await userEvent.click(screen.getByRole('button', { name: new RegExp(id === 'later' ? 'Cycle' : 'Swim') }));
    // The goal page takes the list's place on a phone
    expect(screen.queryByRole('region', { name: 'Coming up' })).not.toBeInTheDocument();
  });
});

describe('Today looking ahead', () => {
  const ahead = (selectedDay = '2026-12-20', isCurrentPeriod = true) =>
    Object.assign(period, { selectedDay, isCurrentPeriod, isToday: false, isFuture: true });

  it('says so, offers the way back, and cannot close out a day that has not happened', async () => {
    ahead();
    dashboardQuery.mockReturnValue(dashboard({ selected_day: '2026-12-20' }));
    renderToday();
    expect(screen.getByText('Sunday · planning ahead')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Close out/ })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Back to today' }));
    expect(goToToday).toHaveBeenCalled();
  });

  it('keeps close out and no way back on today itself', () => {
    dashboardQuery.mockReturnValue(dashboard());
    renderToday();
    expect(screen.getByRole('button', { name: 'Close out Thursday' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Back to today' })).not.toBeInTheDocument();
  });

  it('lets goals be set for a month ahead', () => {
    ahead('2027-01-05', false);
    dashboardQuery.mockReturnValue(dashboard({ goals: [], period_key: '2027-01', selected_day: '2027-01-05' }));
    renderToday();
    expect(screen.getByText('No goals for January yet')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /New goal/ }).length).toBeGreaterThan(0);
  });

  it("does not log a reminder's amount into a day ahead", () => {
    ahead();
    dashboardQuery.mockReturnValue(dashboard({ selected_day: '2026-12-20' }));
    renderToday('/dashboard?log=g&amount=5');
    expect(goToToday).toHaveBeenCalled();
  });
});
