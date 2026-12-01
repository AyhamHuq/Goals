import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { GoalWithProgress } from '../../../types';

const mutateAsync = vi.fn();

vi.mock('../../../hooks/useProgress', () => ({
  useCreateProgress: () => ({ mutateAsync, isPending: false }),
}));
vi.mock('../../../context/PeriodContext', () => ({
  usePeriodContext: () => ({ selectedDay: '2026-11-17' }),
}));
vi.mock('../../Toast', () => ({ useToast: () => ({ showToast: vi.fn() }) }));

import ProgressLogDialog from '../ProgressLogDialog';

const QURAN = {
  id: 'c1',
  name: 'Quran',
  units: [
    { id: 'u1', name: 'pages', to_base: 1, is_main: true, sort_order: 0 },
    { id: 'u2', name: 'juz', to_base: 20, is_main: false, sort_order: 1 },
    { id: 'u3', name: 'hizb', to_base: null, is_main: false, sort_order: 2 },
  ],
};

function makeGoal(overrides: Partial<GoalWithProgress> = {}): GoalWithProgress & { id: string } {
  return {
    id: 'g1',
    user_id: 'me',
    category_id: 'c1',
    period_key: '2026-11',
    title: 'Read 300 pages',
    category: QURAN,
    target_value: 300,
    unit: 'pages',
    frequency_type: 'total',
    goal_type: 'accumulation',
    start_value: null,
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

beforeEach(() => {
  mutateAsync.mockReset();
  mutateAsync.mockResolvedValue({});
});

describe('ProgressLogDialog units', () => {
  it('offers the goal unit and the units it converts to, not units without a rate', () => {
    render(<ProgressLogDialog open onClose={vi.fn()} goal={makeGoal()} />);
    expect(screen.getByRole('tab', { name: 'pages' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'juz' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'hizb' })).not.toBeInTheDocument();
  });

  it('offers no unit choice when the category has no rates', () => {
    const goal = makeGoal({ category: { ...QURAN, units: [QURAN.units[0], QURAN.units[2]] } });
    render(<ProgressLogDialog open onClose={vi.fn()} goal={goal} />);
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
  });

  it('offers no unit choice for a goal without a category', () => {
    render(<ProgressLogDialog open onClose={vi.fn()} goal={makeGoal({ category: null })} />);
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
  });

  it('saves a value logged in another unit converted to the goal unit', async () => {
    render(<ProgressLogDialog open onClose={vi.fn()} goal={makeGoal()} />);
    await userEvent.click(screen.getByRole('tab', { name: 'juz' }));
    await userEvent.type(screen.getByRole('spinbutton'), '2');
    expect(screen.getByText('Saved as 40 pages')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^Log 2 juz/ }));
    expect(mutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({ goal_id: 'g1', value: 40, logged_unit: 'juz', logged_value: 2 }),
    );
  });
});
