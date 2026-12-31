import React from 'react';
import { makeGoal as baseGoal, makeWeightGoal, readingEntry } from '../../../test/makeGoal';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { GoalWithProgress } from '../../../types';

const mutateAsync = vi.fn();
let selectedDay = '2026-11-17';
let isFuture = false;

vi.mock('../../../hooks/useProgress', () => ({
  useCreateProgress: () => ({ mutateAsync, isPending: false }),
}));
vi.mock('../../../context/PeriodContext', () => ({
  usePeriodContext: () => ({ selectedDay, isFuture }),
}));
const showToast = vi.fn();
vi.mock('../../Toast', () => ({ useToast: () => ({ showToast }) }));

import { PracticeContext } from '../../../practice/PracticeContext';
import type { PracticeControls } from '../../../practice/PracticeContext';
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
  return baseGoal({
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
  });
}

/** The setup's matchMedia says no to every query, which is a phone. */
function setDesktop(desktop: boolean) {
  vi.mocked(window.matchMedia).mockImplementation(
    (query: string) => ({ matches: desktop && /min-width:\s*900px/.test(query), media: query, addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown as MediaQueryList,
  );
}

beforeEach(() => {
  setDesktop(false);
  selectedDay = '2026-11-17';
  isFuture = false;
  showToast.mockReset();
  mutateAsync.mockReset();
  mutateAsync.mockResolvedValue({});
});

describe('where typing goes when the sheet opens', () => {
  const amount = () => screen.getByRole('spinbutton');
  const inPractice = (children: React.ReactNode) => (
    <PracticeContext.Provider value={{ on: true } as PracticeControls}>{children}</PracticeContext.Provider>
  );

  it.each([false, true])('to the amount (computer: %s)', (desktop) => {
    setDesktop(desktop);
    render(<ProgressLogDialog open onClose={vi.fn()} goal={makeGoal()} />);
    expect(amount()).toHaveFocus();
  });

  it('in practice too on a computer', () => {
    setDesktop(true);
    render(inPractice(<ProgressLogDialog open onClose={vi.fn()} goal={makeGoal()} />));
    expect(amount()).toHaveFocus();
  });

  it("not on a phone in practice, where the keyboard would cover what the tour asks for: to the sheet", async () => {
    setDesktop(false);
    render(inPractice(<ProgressLogDialog open onClose={vi.fn()} goal={makeGoal()} />));
    expect(screen.getByRole('dialog')).toHaveFocus();
    await userEvent.click(amount());
    expect(amount()).toHaveFocus();
  });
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

describe('ProgressLogDialog initialAmount', () => {
  it('starts at the given amount instead of the middle preset', () => {
    render(<ProgressLogDialog open onClose={vi.fn()} goal={makeGoal()} initialAmount={5} />);
    expect(screen.getByRole('spinbutton')).toHaveValue(5);
  });

  it('logs the given amount as it stands', async () => {
    render(<ProgressLogDialog open onClose={vi.fn()} goal={makeGoal()} initialAmount={5} />);
    await userEvent.click(screen.getByRole('button', { name: /^Log 5 pages/ }));
    expect(mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ goal_id: 'g1', value: 5 }));
  });

  it('starts at the middle preset without it', () => {
    render(<ProgressLogDialog open onClose={vi.fn()} goal={makeGoal({ frequency_type: 'daily', target_value: 30, unit: 'minutes', category: null })} />);
    expect(screen.getByRole('spinbutton')).toHaveValue(30);
  });
});

describe('ProgressLogDialog amount field', () => {
  it('sizes the field in the amount\'s own font so a multi-digit amount is not clipped', () => {
    // The field's width is in ch units, which come from the element's font. Set on the inner
    // input only, ch was measured at body size and "30" showed as "3".
    render(<ProgressLogDialog open onClose={vi.fn()} goal={makeGoal({ frequency_type: 'daily', target_value: 30, unit: 'minutes', category: null })} />);
    const input = screen.getByRole('spinbutton');
    expect(input).toHaveValue(30);
    expect(getComputedStyle(input.parentElement as HTMLElement).fontSize).toBe('56px');
  });
});

describe('ProgressLogDialog and the goal dates', () => {
  it('says so when the server refuses a day outside them', async () => {
    mutateAsync.mockRejectedValue({ isAxiosError: true, response: { data: { error: 'outside_goal_dates' } } });
    render(<ProgressLogDialog open onClose={vi.fn()} goal={makeGoal()} initialAmount={5} />);
    await userEvent.click(screen.getByRole('button', { name: 'Log 5 pages' }));
    expect(showToast).toHaveBeenCalledWith({
      message: "That day is outside this goal's dates (Nov 1 to Nov 30).",
      severity: 'error',
    });
  });
});

describe('a weight goal logged in calories', () => {
  const open = (goal = makeWeightGoal(), day = '2027-01-04') => {
    selectedDay = day;
    render(<ProgressLogDialog open onClose={vi.fn()} goal={goal} />);
  };
  const tab = (name: string) => screen.getByRole('tab', { name });

  it('opens on a change with what the plan asks for, and shows where it leads', async () => {
    open();
    expect(tab('Change')).toHaveAttribute('aria-selected', 'true');
    expect(tab('calories')).toHaveAttribute('aria-selected', 'true');
    expect(tab('Down')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('spinbutton', { name: 'Amount (calories)' })).toHaveValue(385);
    expect(screen.getByText('179.7 → 179.59 pounds')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '770 calories' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Log 385 calories down' }));
    expect(mutateAsync).toHaveBeenCalledWith({ goal_id: 'g1', change: -385, logged_unit: 'calories', logged_for: '2027-01-04', note: undefined });
  });

  it('logs a day that went the other way', async () => {
    open();
    await userEvent.click(tab('Up'));
    const amount = screen.getByRole('spinbutton');
    await userEvent.clear(amount);
    await userEvent.type(amount, '200');
    await userEvent.click(screen.getByRole('button', { name: 'Log 200 calories up' }));
    expect(mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ change: 200 }));
  });

  it('starts on Up in the week the plan goes up', () => {
    open(makeWeightGoal(), '2027-02-04');
    expect(tab('Up')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('spinbutton')).toHaveValue(500);
  });

  it('takes a weigh-in as a reading', async () => {
    open();
    await userEvent.click(tab('Weigh-in'));
    // 500 calories as a weigh-in would be 0.14 pounds
    expect(screen.queryByRole('tab', { name: 'calories' })).not.toBeInTheDocument();
    const reading = screen.getByRole('spinbutton', { name: 'Current pounds' });
    expect(reading).toHaveValue(179.7);
    await userEvent.clear(reading);
    await userEvent.type(reading, '179');
    await userEvent.click(screen.getByRole('button', { name: 'Save 179 pounds' }));
    expect(mutateAsync.mock.calls[0][0]).toMatchObject({ value: 179 });
    expect(mutateAsync.mock.calls[0][0].change).toBeUndefined();
  });

  it('opens on the weigh-in for someone who logs weigh-ins, offering calories for a change', async () => {
    open(makeWeightGoal({ recent_entries: [readingEntry(179.6)] }));
    expect(tab('Weigh-in')).toHaveAttribute('aria-selected', 'true');
    await userEvent.click(tab('Change'));
    expect(tab('calories')).toHaveAttribute('aria-selected', 'true');
    await userEvent.click(tab('pounds'));
    expect(screen.getByRole('spinbutton', { name: 'Amount (pounds)' })).toHaveValue(0.1);
  });

  it('refuses an empty change', async () => {
    open();
    await userEvent.clear(screen.getByRole('spinbutton'));
    await userEvent.click(screen.getByRole('button', { name: 'Log 0 calories' }));
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  it.each([
    ['a goal without a start value', makeWeightGoal({ start_value: null, recent_entries: [] })],
    ['a running total', makeGoal()],
  ])('has no change for %s', (_label, goal) => {
    open(goal);
    expect(screen.queryByRole('tab', { name: 'Change' })).not.toBeInTheDocument();
  });
});

describe('logging ahead', () => {
  it('says the amount counts on that day, and logs it for that day', async () => {
    selectedDay = '2026-11-19';
    isFuture = true;
    render(<ProgressLogDialog open onClose={vi.fn()} goal={makeGoal()} />);
    expect(screen.getByText('Logging ahead: this counts on Thu, Nov 19, not before.')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /^Log \d+ pages$/ }));
    expect(mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ logged_for: '2026-11-19' }));
    expect(showToast).toHaveBeenCalledWith({ message: 'Logged ahead for Thu, Nov 19', severity: 'success' });
  });

  it('says nothing of the sort on a day that has come', () => {
    render(<ProgressLogDialog open onClose={vi.fn()} goal={makeGoal()} />);
    expect(screen.queryByText(/Logging ahead/)).not.toBeInTheDocument();
  });
});
