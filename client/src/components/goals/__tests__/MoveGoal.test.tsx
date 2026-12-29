import React from 'react';
import { makeGoal as baseGoal } from '../../../test/makeGoal';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import type { Category, GoalWithProgress } from '../../../types';

const getCategories = vi.fn();
const updateGoal = vi.fn();
const deleteGoal = vi.fn();
const showToast = vi.fn();

vi.mock('../../shell/shell', () => ({ useIsDesktop: () => false, useShell: () => ({}) }));
vi.mock('../../../context/UserContext', () => ({
  useUserContext: () => ({ selectedUser: { id: 'u1', group_id: 'g1', role: 'member' } }),
}));
vi.mock('../../Toast', () => ({ useToast: () => ({ showToast }) }));
vi.mock('../../../api/categories', () => ({ getCategories: () => getCategories() }));
vi.mock('../../../api/goals', () => ({
  updateGoal: (...a: unknown[]) => updateGoal(...a),
  deleteGoal: (...a: unknown[]) => deleteGoal(...a),
  createGoal: vi.fn(),
  getGoals: () => Promise.resolve([]),
  getRecentPace: () => Promise.resolve({ days: 28, per_day: null, unit: 'pages' }),
}));

import { MoveGoalPanel, MoveSuggestionCard } from '../MoveGoal';

const reading: Category = {
  id: 'c-read',
  name: 'Reading',
  icon: 'bookmark',
  sort_order: 0,
  goal_type: 'accumulation',
  units: [{ id: 'r1', name: 'pages', to_base: 1, is_main: true, sort_order: 0 }],
  goals_this_month: 2,
};

function rejectedGoal(
  overrides: Partial<GoalWithProgress & { id: string }> = {},
): GoalWithProgress & { id: string } {
  return baseGoal({
    id: 'g1',
    user_id: 'u1',
    category_id: 'c-read',
    period_key: '2026-11',
    start_date: '2026-11-01',
    end_date: '2026-11-30',
    schedule: null,
    season: null,
    month: null,
    title: 'Read 4 books',
    category: { id: 'c-read', name: 'Reading', units: reading.units },
    target_value: 4,
    unit: 'books',
    frequency_type: 'total',
    goal_type: 'accumulation',
    start_value: null,
    status: 'rejected',
    status_reason: 'new_unit',
    status_note: 'Books vary too much in length. Could you track pages instead?',
    status_decided_by: 'Omar',
    status_decided_at: new Date().toISOString(),
    current_value: 0,
    expected_value: null,
    percentage: 0,
    on_track: null,
    recent_entries: [],
    day_entries: [],
    day_entry_count: 0,
    like_count: 0,
    liked_by: [],
    ...overrides,
  });
}

function renderWith(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

beforeEach(() => {
  [getCategories, updateGoal, deleteGoal, showToast].forEach((m) => m.mockReset());
  getCategories.mockResolvedValue([reading]);
  updateGoal.mockResolvedValue({ id: 'g1' });
  deleteGoal.mockResolvedValue(undefined);
});

describe('MoveSuggestionCard (phone)', () => {
  it("suggests the same type's main unit", async () => {
    renderWith(<MoveSuggestionCard goal={rejectedGoal()} />);
    expect(await screen.findByText('Reading · pages')).toBeInTheDocument();
    expect(screen.getByText('Set a new target in pages')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Another type…' })).toBeInTheDocument();
  });

  it('opens the edit form on that type and unit with "Use this", asking for a new target', async () => {
    renderWith(<MoveSuggestionCard goal={rejectedGoal()} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Use this' }));
    const target = await screen.findByLabelText('Target for November');
    expect(target).toHaveValue('');
    expect(screen.getByRole('radio', { name: 'pages' })).toHaveAttribute('aria-checked', 'true');
    await userEvent.type(target, '400');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(updateGoal).toHaveBeenCalled());
    expect(updateGoal).toHaveBeenCalledWith(
      'g1',
      expect.objectContaining({ category_id: 'c-read', unit: 'pages', target_value: 400 }),
    );
  });

  it('opens the type list for "Another type…"', async () => {
    renderWith(<MoveSuggestionCard goal={rejectedGoal()} />);
    await screen.findByText('Reading · pages');
    await userEvent.click(await screen.findByRole('button', { name: 'Another type…' }));
    expect(await screen.findByRole('heading', { name: 'What are you working toward?' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Propose a type/ })).not.toBeInTheDocument();
  });

  it('offers only "Another type…" when the type itself was refused', async () => {
    renderWith(
      <MoveSuggestionCard
        goal={rejectedGoal({ category_id: 'c-gone', status_reason: 'new_type' })}
      />,
    );
    expect(
      await screen.findByText('Choose an approved type to keep this goal.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Use this' })).not.toBeInTheDocument();
  });
});

describe('MoveGoalPanel (desktop)', () => {
  it('shows the note, the suggestion and the actions', async () => {
    renderWith(<MoveGoalPanel goal={rejectedGoal()} />);
    expect(screen.getByText('Not approved')).toBeInTheDocument();
    expect(screen.getByText(/Books vary too much in length/)).toBeInTheDocument();
    expect(screen.getByText('Omar, admin · today')).toBeInTheDocument();
    expect(await screen.findByRole('radio', { name: /Reading · pages/ })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Delete goal' })).toBeInTheDocument();
  });

  it('moves the goal to the suggested type with a new target', async () => {
    renderWith(<MoveGoalPanel goal={rejectedGoal()} />);
    await userEvent.type(await screen.findByLabelText('New target'), '400');
    expect(screen.getByText('pages this month')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Move and keep goal' }));
    await waitFor(() => expect(updateGoal).toHaveBeenCalled());
    expect(updateGoal).toHaveBeenCalledWith('g1', {
      category_id: 'c-read',
      unit: 'pages',
      target_value: 400,
    });
    expect(showToast).toHaveBeenCalledWith(expect.objectContaining({ severity: 'success' }));
  });

  it('asks for a target first', async () => {
    renderWith(<MoveGoalPanel goal={rejectedGoal()} />);
    await screen.findByRole('radio', { name: /Reading · pages/ });
    await userEvent.click(screen.getByRole('button', { name: 'Move and keep goal' }));
    expect(await screen.findByText('Enter a new target above zero.')).toBeInTheDocument();
    expect(updateGoal).not.toHaveBeenCalled();
  });

  it('opens the type list for "Another type…"', async () => {
    renderWith(<MoveGoalPanel goal={rejectedGoal()} />);
    await userEvent.click(await screen.findByRole('radio', { name: 'Another type…' }));
    await userEvent.click(screen.getByRole('button', { name: 'Move and keep goal' }));
    expect(await screen.findByRole('heading', { name: 'What are you working toward?' })).toBeInTheDocument();
  });

  it('deletes the goal after confirming', async () => {
    renderWith(<MoveGoalPanel goal={rejectedGoal()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Delete goal' }));
    expect(deleteGoal).not.toHaveBeenCalled();
    await userEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(deleteGoal).toHaveBeenCalledWith('g1'));
  });
});
