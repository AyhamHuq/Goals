import React from 'react';
import { makeGoal as baseGoal } from '../../../test/makeGoal';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { GoalWithProgress, PersonalDashboardResponse } from '../../../types';

const mutate = vi.fn();
vi.mock('../../../hooks/useGoals', () => ({
  useUpdateGoal: () => ({ mutate, isPending: false }),
}));
vi.mock('../../Toast', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
// The log sheet has its own tests: here only what it is opened with matters
vi.mock('../../progress/ProgressLogDialog', () => ({
  default: ({ open, goal, initialAmount }: { open: boolean; goal: { id: string }; initialAmount?: number }) =>
    open ? <div data-testid="log-sheet">{`${goal.id}:${initialAmount ?? 'none'}`}</div> : null,
}));

import WelcomeBack from '../WelcomeBack';

function goal(over: Partial<GoalWithProgress>): GoalWithProgress {
  return baseGoal({
    id: 'g',
    user_id: 'me',
    category_id: 'c1',
    period_key: '2026-12',
    title: 'Goal',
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
    current_value: 120,
    expected_value: null,
    percentage: 40,
    on_track: null,
    recent_entries: [],
    day_entries: [],
    day_entry_count: 0,
    like_count: 0,
    liked_by: [],
    ...over,
  });
}

function dashboard(goals: GoalWithProgress[]): PersonalDashboardResponse {
  return {
    period_key: '2026-12',
    days_in_month: 31,
    days_elapsed: 17,
    weeks_elapsed: 2.4,
    streak: 0,
    day_completed: false,
    selected_day: '2026-12-17',
    last_logged_on: '2026-12-10',
    goals,
    upcoming: [],
    ended: [],
    active_challenge: null,
  };
}

const READ = goal({ id: 'read', title: 'Read 300 pages', current_value: 150 });
const RUN = goal({ id: 'run', title: 'Run 100 miles', unit: 'miles', target_value: 100, current_value: 38 });
const PRAY = goal({ id: 'pray', title: 'Pray on time', unit: 'times', frequency_type: 'daily', target_value: 1, current_value: 9 });

beforeEach(() => mutate.mockReset());

const renderIt = (goals = [READ, RUN, PRAY], onDismiss = vi.fn()) => {
  render(<WelcomeBack name="Omar" data={dashboard(goals)} day="2026-12-17" onDismiss={onDismiss} />);
  return onDismiss;
};

describe('WelcomeBack', () => {
  it('greets the member and says how many days are left', () => {
    renderIt();
    expect(screen.getByRole('heading', { name: 'Welcome back, Omar.' })).toBeInTheDocument();
    expect(screen.getByText(/Life happens\. Here's a fresh plan for the 14 days left in December/)).toBeInTheDocument();
  });

  it('shows the old daily amount struck through next to the new one, per goal', () => {
    renderIt();
    const list = screen.getByRole('list', { name: 'Your plan' });
    expect(list.querySelectorAll('li')).toHaveLength(3);
    const old = screen.getAllByText('9.7 pages a day')[0];
    expect(old.tagName).toBe('S');
    expect(screen.getByText('11 pages a day')).toBeInTheDocument(); // 150 pages left over 14 days
    expect(screen.getByText('Fresh start today')).toBeInTheDocument();
  });

  it('offers to lower a goal that is out of reach, and saves it through the goal edit', async () => {
    renderIt();
    expect(screen.getByText(/would be a stretch/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Lower to 80 miles?' }));
    expect(mutate).toHaveBeenCalledWith({ id: 'run', data: { target_value: 80 } }, expect.any(Object));
    // The reachable goal and the daily goal get no such offer
    expect(screen.getAllByRole('button', { name: /^Lower to/ })).toHaveLength(1);
  });

  it('opens the log sheet for the goal furthest behind, with a small amount filled in', async () => {
    renderIt();
    expect(screen.queryByTestId('log-sheet')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Log 2 miles' }));
    expect(screen.getByTestId('log-sheet')).toHaveTextContent('run:2');
  });

  it('goes to Today with "Keep my plan"', async () => {
    const onDismiss = renderIt();
    await userEvent.click(screen.getByRole('button', { name: 'Keep my plan, go to Today' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('plans only the active goals', () => {
    renderIt([READ, goal({ id: 'w', title: 'Waiting goal', status: 'pending' })]);
    expect(screen.queryByText('Waiting goal')).not.toBeInTheDocument();
    expect(screen.getByText('Read 300 pages')).toBeInTheDocument();
  });
});
