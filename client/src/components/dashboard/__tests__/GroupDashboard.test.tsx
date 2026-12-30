import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi, describe, it, expect } from 'vitest';
import { makeGoal } from '../../../test/makeGoal';
import type { UserGoalSummary } from '../../../types';

const users: UserGoalSummary[] = [
  { user: { id: 'me', display_name: 'Me', avatar_color: '#111' }, goals: [makeGoal({ id: 'g1', title: 'Read', period_key: '2026-12', percentage: 40, current_value: 40, on_track: false })], ended: [makeGoal({ id: 'g0', title: 'Swim', start_date: '2026-11-20', end_date: '2026-12-05', percentage: 100 })] },
  { user: { id: 'layla', display_name: 'Layla', avatar_color: '#222' }, goals: [makeGoal({ id: 'g2', title: 'Khatm', start_date: '2026-10-01', end_date: '2027-03-31', percentage: 50, month: { planned: 100, done: 25, percentage: 25 } })], ended: [] },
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

  it('shows a goal that ended this month too, as it counts in the average', async () => {
    render(<GroupDashboard />);
    expect(screen.getByText('70%')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Me: 0 of 1 goals on pace, 1 ended' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^M?\s*Me/ }));
    expect(screen.getByRole('button', { name: /^Swim\s*Ended/ })).toBeInTheDocument();
  });

  it("draws a longer goal's bar by its share of the month, like the average beside it", () => {
    render(<GroupDashboard />);
    expect(screen.getByText('25%')).toBeInTheDocument();
    const bars = screen.getByRole('img', { name: /^Layla:/ });
    expect(bars.querySelector('span > div > div')).toHaveStyle({ width: '25%' });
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
