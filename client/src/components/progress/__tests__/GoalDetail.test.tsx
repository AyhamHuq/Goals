import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { GoalWithProgress, ProgressEntry, User } from '../../../types';

const entries: ProgressEntry[] = [
  { id: 'e2', goal_id: 'g1', value: 12, logged_for: '2026-11-16', note: null, logged_unit: null, logged_value: null, created_at: '2026-11-16T08:00:00Z', updated_at: '' },
  { id: 'e1', goal_id: 'g1', value: 20, logged_for: '2026-11-15', note: 'Weekend catch-up', logged_unit: 'juz', logged_value: 1, created_at: '2026-11-15T08:00:00Z', updated_at: '' },
];
const fetchGoalLikes = vi.fn();
const likeGoal = vi.fn();
const unlikeGoal = vi.fn();

vi.mock('../../../hooks/useProgress', () => ({
  useProgress: () => ({ data: entries, isLoading: false }),
  useUpdateProgress: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeleteProgress: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock('../../../hooks/useGoals', () => ({
  useDeleteGoal: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock('../../../api/likes', () => ({
  fetchGoalLikes: (id: string) => fetchGoalLikes(id),
  likeGoal: (id: string, date: string) => likeGoal(id, date),
  unlikeGoal: (id: string, date: string) => unlikeGoal(id, date),
}));
vi.mock('../../../context/UserContext', () => ({
  useUserContext: () => ({
    selectedUser: { id: 'me', display_name: 'Omar', avatar_color: '#2F6B5A' } as User,
    users: [
      { id: 'me', display_name: 'Omar', avatar_color: '#2F6B5A' },
      { id: 'layla', display_name: 'Layla', avatar_color: '#8B5A2B' },
    ] as User[],
  }),
}));
vi.mock('../../Toast', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('../../goals/GoalFormDialog', () => ({
  default: ({ open }: { open: boolean }) => (open ? <div data-testid="goal-form" /> : null),
}));
vi.mock('../ProgressLogDialog', () => ({
  default: ({ open }: { open: boolean }) => (open ? <div data-testid="log-sheet" /> : null),
}));

import GoalDetail from '../GoalDetail';

function makeGoal(overrides: Partial<GoalWithProgress> = {}): GoalWithProgress & { id: string } {
  return {
    id: 'g1',
    user_id: 'me',
    category_id: 'c1',
    period_key: '2026-11',
    title: 'Read 300 pages',
    category: {
      id: 'c1',
      name: 'Quran',
      units: [
        { id: 'u1', name: 'pages', to_base: 1, is_main: true, sort_order: 0 },
        { id: 'u2', name: 'juz', to_base: 20, is_main: false, sort_order: 1 },
        { id: 'u3', name: 'hizb', to_base: null, is_main: false, sort_order: 2 },
      ],
    },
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

function renderDetail(props: Partial<React.ComponentProps<typeof GoalDetail>> = {}) {
  return render(<GoalDetail goal={makeGoal()} variant="page" daysElapsed={17} selectedDay="2026-11-17" onBack={vi.fn()} {...props} />);
}

beforeEach(() => {
  [fetchGoalLikes, likeGoal, unlikeGoal].forEach((m) => m.mockReset());
  fetchGoalLikes.mockResolvedValue({ likes_by_date: {} });
});

describe('GoalDetail', () => {
  it('shows the value, the monthly target and how far ahead it is', () => {
    renderDetail();
    expect(screen.getByRole('heading', { level: 1, name: 'Read 300 pages' })).toBeInTheDocument();
    expect(screen.getByText('182')).toBeInTheDocument();
    expect(screen.getByText(/of 300 pages/)).toBeInTheDocument();
    expect(screen.getByText('12 ahead')).toBeInTheDocument();
  });

  it('describes the pace chart with the projected finish', () => {
    renderDetail();
    expect(screen.getByText('Finishes around Nov 29')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Running total by day for Read 300 pages.*Finishes around Nov 29/ })).toBeInTheDocument();
  });

  it('switches the figures to another unit of the category', async () => {
    renderDetail();
    // hizb has no rate, so it cannot be offered
    expect(screen.queryByRole('tab', { name: 'Hizb' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Juz' }));
    expect(screen.getByText('9.1')).toBeInTheDocument();
    expect(screen.getByText(/of 15 juz/)).toBeInTheDocument();
  });

  it('lists entries, keeping the unit they were logged in', () => {
    renderDetail();
    expect(screen.getByText('+12 pages')).toBeInTheDocument();
    expect(screen.getByText('+1 juz')).toBeInTheDocument();
    expect(screen.getByText('Weekend catch-up')).toBeInTheDocument();
    expect(screen.getByText('No note')).toBeInTheDocument();
  });

  it('shows who cheered an entry on my own goal', async () => {
    fetchGoalLikes.mockResolvedValue({ likes_by_date: { '2026-11-16': ['layla'] } });
    renderDetail();
    expect(await screen.findByRole('img', { name: 'Cheered by Layla' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /cheer/i })).not.toBeInTheDocument();
  });

  it('lets me cheer someone else’s entry', async () => {
    likeGoal.mockResolvedValue({ like_count: 1, liked_by: ['me'] });
    renderDetail({ goal: makeGoal({ user_id: 'layla' }), readOnly: true, variant: 'sheet', ownerName: 'Layla', onClose: vi.fn() });
    const cheer = (await screen.findAllByRole('button', { name: 'Add a cheer' }))[0];
    await userEvent.click(cheer);
    expect(likeGoal).toHaveBeenCalledWith('g1', '2026-11-16');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Remove your cheer' })).toBeInTheDocument());
  });

  it('has no editing on someone else’s goal', () => {
    renderDetail({ readOnly: true, variant: 'sheet', onClose: vi.fn() });
    expect(screen.queryByRole('button', { name: 'Edit goal' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete entry' })).not.toBeInTheDocument();
  });

  it('edits the goal and asks before deleting it', async () => {
    renderDetail();
    await userEvent.click(screen.getByRole('button', { name: 'Edit goal' }));
    expect(screen.getByTestId('goal-form')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Delete goal' }));
    expect(screen.getByText('Delete this goal?')).toBeInTheDocument();
  });

  it('hides logging and editing for a goal waiting on approval, but still allows deleting it', () => {
    renderDetail({ goal: makeGoal({ status: 'pending', status_reason: 'new_type' }) });
    expect(screen.getByText(/An admin is reviewing Quran/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Log pages' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit goal' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete goal' })).toBeInTheDocument();
  });

  it('hides logging for a goal that was not approved, and shows the admin’s note', () => {
    renderDetail({
      goal: makeGoal({ status: 'rejected', status_reason: 'new_unit', status_note: 'Track pages instead', status_decided_by: 'Omar', status_decided_at: new Date().toISOString() }),
    });
    expect(screen.queryByRole('button', { name: 'Log pages' })).not.toBeInTheDocument();
    expect(screen.getByText(/Not approved\. “Track pages instead” · Omar, admin · today/)).toBeInTheDocument();
  });

  it('goes back and opens the log sheet on the full-screen page', async () => {
    const onBack = vi.fn();
    renderDetail({ onBack });
    await userEvent.click(screen.getByRole('button', { name: 'Log pages' }));
    expect(screen.getByTestId('log-sheet')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Back to Today' }));
    expect(onBack).toHaveBeenCalled();
  });
});
