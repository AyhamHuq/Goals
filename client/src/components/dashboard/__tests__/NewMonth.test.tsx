import React from 'react';
import { makeGoal as baseGoal } from '../../../test/makeGoal';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { GoalWithProgress } from '../../../types';

const mutate = vi.fn();
vi.mock('../../../hooks/useGoals', () => ({
  useCarryOver: () => ({ mutate, isPending: false }),
}));
const groupData = vi.fn();
vi.mock('../../../hooks/useDashboard', () => ({
  useGroupDashboard: () => ({ data: groupData() }),
}));
vi.mock('../../Toast', () => ({ useToast: () => ({ showToast: vi.fn() }) }));

import NewMonth from '../NewMonth';

function goal(over: Partial<GoalWithProgress>): GoalWithProgress {
  return baseGoal({
    id: 'g',
    user_id: 'me',
    category_id: 'c',
    period_key: '2026-11',
    title: 'Goal',
    category: null,
    target_value: 100,
    unit: 'miles',
    frequency_type: 'total',
    goal_type: 'accumulation',
    start_value: null,
    status: 'active',
    status_reason: null,
    status_note: null,
    status_decided_by: null,
    status_decided_at: null,
    current_value: 100,
    expected_value: null,
    percentage: 100,
    on_track: null,
    recent_entries: [],
    day_entries: [],
    day_entry_count: 0,
    like_count: 0,
    liked_by: [],
    ...over,
  });
}

const RUN = goal({ id: 'run', title: 'Run', target_value: 100, current_value: 100, percentage: 100 });
const READ = goal({ id: 'read', title: 'Read', unit: 'pages', target_value: 300, current_value: 270, percentage: 90 });
const PRAY = goal({ id: 'pray', title: 'Pray on time', unit: 'times', frequency_type: 'daily', target_value: 1, current_value: 30, percentage: 100 });

const member = (id: string, name: string, goals: number) => ({
  user: { id, display_name: name, avatar_color: '#000' },
  goals: Array.from({ length: goals }, () => goal({})),
  ended: [],
});

beforeEach(() => {
  mutate.mockReset();
  groupData.mockReturnValue({ users: [] });
});

function renderIt(over: { candidates?: GoalWithProgress[]; covered?: Record<string, string>; onAddGoal?: () => void; onDismiss?: () => void } = {}) {
  const all = [RUN, READ, PRAY];
  const props = {
    userId: 'me',
    groupId: 'grp',
    periodKey: '2026-12',
    day: '2026-12-02',
    lastMonthGoals: all,
    candidates: all,
    onAddGoal: vi.fn(),
    onDismiss: vi.fn(),
    ...over,
  };
  render(<NewMonth {...props} />);
  return props;
}

describe('NewMonth', () => {
  it("shows last month's result and a one-line summary", () => {
    renderIt();
    expect(screen.getByRole('heading', { name: "New month. Set December's goals." })).toBeInTheDocument();
    expect(screen.getByText(/November goals done\./)).toBeInTheDocument();
    expect(screen.getByText(/Run got there, and Read came up 30 pages short\./)).toBeInTheDocument();
  });

  it('lists each goal with its suggested target: up, down or the same', () => {
    renderIt();
    expect(screen.getByRole('heading', { name: 'Carry over from November' })).toBeInTheDocument();
    expect(screen.getByText('110 miles total')).toBeInTheDocument();
    expect(screen.getByText('Up from 100: you hit it')).toBeInTheDocument();
    expect(screen.getByText('250 pages total')).toBeInTheDocument();
    expect(screen.getByText('Down from 300: a target you can hit')).toBeInTheDocument();
    expect(screen.getByText('1 times/day')).toBeInTheDocument();
    expect(screen.getByText('Same as November')).toBeInTheDocument();
  });

  it('creates the ticked goals with their targets', async () => {
    renderIt();
    await userEvent.click(screen.getByRole('button', { name: 'Start December with 3 goals' }));
    expect(mutate).toHaveBeenCalledWith(
      [
        { from_goal_id: 'run', target_value: 110 },
        { from_goal_id: 'read', target_value: 250 },
        { from_goal_id: 'pray', target_value: 1 },
      ],
      expect.any(Object),
    );
  });

  it('leaves out a goal that is unticked, and counts the rest', async () => {
    renderIt();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Carry over Read' }));
    await userEvent.click(screen.getByRole('button', { name: 'Start December with 2 goals' }));
    expect(mutate.mock.calls[0][0].map((p: { from_goal_id: string }) => p.from_goal_id)).toEqual(['run', 'pray']);
  });

  it('leaves out a goal whose type a longer goal covers, unless it is ticked', async () => {
    renderIt({ covered: { read: '600 pages by Mar 31' } });
    expect(screen.getByRole('checkbox', { name: 'Carry over Read' })).not.toBeChecked();
    expect(screen.getByText('Already covered by “600 pages by Mar 31”')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start December with 2 goals' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Carry over Read' }));
    expect(screen.getByRole('button', { name: 'Start December with 3 goals' })).toBeInTheDocument();
  });

  it('cannot start with nothing ticked', async () => {
    renderIt({ candidates: [RUN] });
    await userEvent.click(screen.getByRole('checkbox', { name: 'Carry over Run' }));
    expect(screen.getByRole('button', { name: 'Start December with 0 goals' })).toBeDisabled();
  });

  it('lets the target be adjusted inline with Edit', async () => {
    renderIt();
    await userEvent.click(screen.getByRole('button', { name: 'Edit target for Read' }));
    const field = screen.getByLabelText('Target for Read');
    await userEvent.clear(field);
    await userEvent.type(field, '275');
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByText('275 pages total')).toBeInTheDocument();
    expect(screen.getByText('Your target')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Start December with 3 goals' }));
    expect(mutate.mock.calls[0][0]).toContainEqual({ from_goal_id: 'read', target_value: 275 });
  });

  it('refuses an edit that is not a positive number', async () => {
    renderIt();
    await userEvent.click(screen.getByRole('button', { name: 'Edit target for Read' }));
    await userEvent.clear(screen.getByLabelText('Target for Read'));
    await userEvent.type(screen.getByLabelText('Target for Read'), '0');
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByText('Enter a number above 0')).toBeInTheDocument();
  });

  it('goes to the new goal flow with "Add a new goal"', async () => {
    const props = renderIt();
    await userEvent.click(screen.getByRole('button', { name: 'Add a new goal' }));
    expect(props.onAddGoal).toHaveBeenCalledTimes(1);
  });

  it('can be dismissed', async () => {
    const props = renderIt();
    await userEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(props.onDismiss).toHaveBeenCalledTimes(1);
  });

  it('names only the family members who have set their goals, never anyone who has not', () => {
    groupData.mockReturnValue({
      users: [member('me', 'Omar', 0), member('a', 'Layla', 2), member('b', 'Adam', 1), member('c', 'Sara', 0)],
    });
    renderIt();
    expect(screen.getByText('Layla and Adam have set theirs.')).toBeInTheDocument();
    expect(screen.queryByText(/Sara/)).not.toBeInTheDocument();
  });

  it('says nothing about the family when nobody has set theirs', () => {
    groupData.mockReturnValue({ users: [member('me', 'Omar', 0), member('c', 'Sara', 0)] });
    renderIt();
    expect(screen.queryByText(/set theirs/)).not.toBeInTheDocument();
  });

  it('does not count my own goals in the family line', () => {
    groupData.mockReturnValue({ users: [member('me', 'Omar', 3)] });
    renderIt();
    expect(screen.queryByText(/set theirs/)).not.toBeInTheDocument();
    expect(within(document.body).queryByText(/Omar/)).not.toBeInTheDocument();
  });
});
