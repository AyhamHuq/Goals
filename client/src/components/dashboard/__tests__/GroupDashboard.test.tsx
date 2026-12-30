import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi, describe, it, expect } from 'vitest';
import type { GoalWithProgress, UserGoalSummary } from '../../../types';

const users: UserGoalSummary[] = [
  { user: { id: 'me', display_name: 'Me', avatar_color: '#111' }, goals: [{ id: 'g1', title: 'Read', percentage: 40, status: 'active', goal_type: 'accumulation', day_entry_count: 0 } as GoalWithProgress], ended: [{ id: 'g0', title: 'Swim', percentage: 100, status: 'active', goal_type: 'accumulation', day_entry_count: 0 } as GoalWithProgress] },
  { user: { id: 'layla', display_name: 'Layla', avatar_color: '#222' }, goals: [], ended: [] },
];

vi.mock('../../../hooks/useDashboard', () => ({
  useGroupDashboard: () => ({ data: { users }, isLoading: false, isError: false }),
  usePersonalDashboard: () => ({ data: undefined }),
}));
vi.mock('../../../context/UserContext', () => ({
  useUserContext: () => ({ selectedUser: { id: 'me', group_id: 'grp' } }),
}));
vi.mock('../../../context/PeriodContext', () => ({
  usePeriodContext: () => ({ periodKey: '2026-12', selectedDay: '2026-12-10', isToday: true }),
}));
vi.mock('../../shell/shell', () => ({ useIsDesktop: () => false, useShell: () => ({}) }));
vi.mock('../ChallengeCard', () => ({ default: () => null }));
vi.mock('../../progress/GoalDetail', () => ({ default: () => null }));
vi.mock('../race/GoalTypeRace', () => ({
  default: ({ users: u, currentUserId }: { users: UserGoalSummary[]; currentUserId: string }) => (
    <div>{`race:${u.length} people, me=${currentUserId}`}</div>
  ),
}));

import GroupDashboard from '../GroupDashboard';

describe('GroupDashboard', () => {
  it('lists people by default', () => {
    render(<GroupDashboard />);
    expect(screen.getByText('Layla')).toBeInTheDocument();
    expect(screen.queryByText(/^race:/)).not.toBeInTheDocument();
  });

  it('counts a goal that ended this month in the average, without listing it', () => {
    render(<GroupDashboard />);
    expect(screen.getByText('70%')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Me: 0 of 1 goals on pace' })).toBeInTheDocument();
    expect(screen.queryByText('Swim')).not.toBeInTheDocument();
  });

  it('shows the goal type race under "By goal type"', async () => {
    const user = userEvent.setup();
    render(<GroupDashboard />);
    await user.click(screen.getByRole('tab', { name: 'By goal type' }));
    expect(screen.getByText('race:2 people, me=me')).toBeInTheDocument();
    expect(screen.queryByText('Layla')).not.toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'People' }));
    expect(screen.getByText('Layla')).toBeInTheDocument();
  });
});
