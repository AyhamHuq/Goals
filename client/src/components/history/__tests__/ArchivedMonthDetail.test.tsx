import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { GoalWithProgress } from '../../../types';
import { makeGoal } from '../../../test/makeGoal';

const summaryGoals = vi.fn<[], GoalWithProgress[]>();
const copy = vi.fn();
vi.mock('../../../hooks/useHistory', () => ({
  useHistoryDetail: () => ({ data: { goals: summaryGoals() }, isLoading: false, isError: false }),
}));
vi.mock('../../../hooks/useDailyCompletions', () => ({ useDayCompletions: () => ({ data: [] }) }));
vi.mock('../../../hooks/useGoals', () => ({ useCopyFromPrevious: () => ({ mutate: copy, isPending: false }) }));
vi.mock('../../../context/PeriodContext', () => ({ usePeriodContext: () => ({ isCurrentPeriod: true }) }));

import ArchivedMonthDetail from '../ArchivedMonthDetail';

const quran = makeGoal({
  id: 'q',
  title: 'Read the whole Quran',
  start_date: '2027-01-01',
  end_date: '2027-03-31',
  target_value: 600,
  percentage: 47,
  month: { planned: 274, done: 281, percentage: 102.6 },
});
const weight = makeGoal({
  id: 'w',
  title: 'Cut',
  goal_type: 'measurement',
  unit: 'lbs',
  start_value: 158,
  target_value: 150,
  start_date: '2027-01-01',
  end_date: '2027-07-31',
  month: { planned: 155.2, done: 155.4, percentage: 94 },
});
const fitness = makeGoal({
  id: 'f',
  title: 'Move',
  period_key: '2027-01',
  category: { id: 'c', name: 'Fitness', units: [] },
  percentage: 88,
});

const renderJanuary = (goals: GoalWithProgress[]) => {
  summaryGoals.mockReturnValue(goals);
  return render(<ArchivedMonthDetail periodKey="2027-01" userId="u1" />);
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 1, 10, 12));
  copy.mockReset();
});
afterEach(() => vi.useRealTimers());

describe('ArchivedMonthDetail with longer goals', () => {
  it("shows the month's share of each and counts it in the average", () => {
    renderJanuary([quran, weight, fitness]);
    expect(screen.getByText('281 pages · 100%')).toBeInTheDocument();
    expect(screen.getByText("January's share was 274. Runs to March 31.")).toBeInTheDocument();
    expect(screen.getByText('155.4 lbs · 94%')).toBeInTheDocument();
    expect(screen.getByText('The plan was 155.2 by January 31. Runs to July 31.')).toBeInTheDocument();
    // (100 + 94 + 88) / 3
    expect(screen.getByText('94%')).toBeInTheDocument();
    expect(screen.getByText(/1 of 3 goals completed/)).toBeInTheDocument();
  });

  it('leaves a month with nothing planned out of the figures', () => {
    renderJanuary([{ ...quran, month: { planned: 0, done: 0, percentage: null } }, fitness]);
    expect(screen.getByText(/0 of 1 goals completed/)).toBeInTheDocument();
    expect(screen.getByText('Nothing was planned for January. Runs to March 31.')).toBeInTheDocument();
    expect(screen.getByText('88%')).toBeInTheDocument();
  });

  it('copies only the one-month goals, and says the rest carry on', async () => {
    renderJanuary([quran, fitness]);
    await userEvent.click(screen.getByRole('button', { name: 'Copy Fitness to February' }));
    expect(copy).toHaveBeenCalledWith({ user_id: 'u1', from_period_key: '2027-01', to_period_key: '2027-02' });
    expect(screen.getByText('Longer goals carry on by themselves.')).toBeInTheDocument();
  });

  it('counts several monthly goals', () => {
    renderJanuary([fitness, { ...fitness, id: 'f2' }]);
    expect(screen.getByRole('button', { name: 'Copy 2 monthly goals to February' })).toBeInTheDocument();
    expect(screen.queryByText('Longer goals carry on by themselves.')).not.toBeInTheDocument();
  });

  it('offers no copy when there are no monthly goals', () => {
    renderJanuary([quran]);
    expect(screen.queryByRole('button', { name: /Copy/ })).not.toBeInTheDocument();
  });
});
