import React from 'react';
import { changeEntry, makeGoal as baseGoal, makeWeightGoal, readingEntry } from '../../../test/makeGoal';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { GoalWithProgress, ProgressEntry, User } from '../../../types';

const pageEntries: ProgressEntry[] = [
  { id: 'e2', goal_id: 'g1', value: 12, logged_for: '2026-11-16', note: null, logged_unit: null, logged_value: null, is_change: false, created_at: '2026-11-16T08:00:00Z', updated_at: '' },
  { id: 'e1', goal_id: 'g1', value: 20, logged_for: '2026-11-15', note: 'Weekend catch-up', logged_unit: 'juz', logged_value: 1, is_change: false, created_at: '2026-11-15T08:00:00Z', updated_at: '' },
];
let entries = pageEntries;
const updateEntry = vi.fn();
const fetchGoalLikes = vi.fn();
const likeGoal = vi.fn();
const unlikeGoal = vi.fn();

vi.mock('../../../hooks/useProgress', () => ({
  useProgress: () => ({ data: entries, isLoading: false }),
  useUpdateProgress: () => ({ mutateAsync: (args: unknown) => updateEntry(args), isPending: false }),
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
  default: ({ open, startAtSchedule }: { open: boolean; startAtSchedule?: boolean }) =>
    open ? <div data-testid="goal-form">{startAtSchedule ? 'schedule' : 'review'}</div> : null,
}));
vi.mock('../ProgressLogDialog', () => ({
  default: ({ open }: { open: boolean }) => (open ? <div data-testid="log-sheet" /> : null),
}));

import GoalDetail from '../GoalDetail';

function makeGoal(overrides: Partial<GoalWithProgress> = {}): GoalWithProgress & { id: string } {
  return baseGoal({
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
  });
}

function renderDetail(props: Partial<React.ComponentProps<typeof GoalDetail>> = {}) {
  return render(<GoalDetail goal={makeGoal()} variant="page" selectedDay="2026-11-17" onBack={vi.fn()} {...props} />);
}

beforeEach(() => {
  entries = pageEntries;
  [updateEntry, fetchGoalLikes, likeGoal, unlikeGoal].forEach((m) => m.mockReset());
  updateEntry.mockResolvedValue({});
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

  describe('editing an entry', () => {
    const editRow = async (amount: string) => {
      renderDetail();
      const row = screen.getByText(amount).closest('div')!.parentElement!;
      await userEvent.click(within(row).getByRole('button', { name: 'Edit entry' }));
    };

    it('opens in the unit the entry was logged in, with the amount as logged', async () => {
      await editRow('+1 juz');
      expect(screen.getByRole('tab', { name: 'juz', selected: true })).toBeInTheDocument();
      expect(screen.getByLabelText('Amount (juz)')).toHaveValue(1);
    });

    it('offers only units that convert, and none for a goal without any', async () => {
      await editRow('+12 pages');
      expect(screen.getByRole('tab', { name: 'pages', selected: true })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'juz' })).toBeInTheDocument();
      expect(screen.queryByRole('tab', { name: 'hizb' })).not.toBeInTheDocument();
    });

    it('changes an entry to another unit, saving the goal-unit value and what was typed', async () => {
      await editRow('+12 pages');
      await userEvent.click(screen.getByRole('tab', { name: 'juz' }));
      const amount = screen.getByLabelText('Amount (juz)');
      await userEvent.clear(amount);
      await userEvent.type(amount, '2');
      await userEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(updateEntry).toHaveBeenCalledWith({
        id: 'e2',
        data: { value: 40, note: undefined, logged_unit: 'juz', logged_value: 2 },
      });
    });

    it('changes a converted entry back to the goal unit, clearing the logged unit', async () => {
      await editRow('+1 juz');
      await userEvent.click(screen.getByRole('tab', { name: 'pages' }));
      const amount = screen.getByLabelText('Amount (pages)');
      await userEvent.clear(amount);
      await userEvent.type(amount, '25');
      await userEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(updateEntry).toHaveBeenCalledWith({
        id: 'e1',
        data: { value: 25, note: 'Weekend catch-up', logged_unit: null, logged_value: null },
      });
    });

    it('keeps the logged unit in step when only the amount of a converted entry changes', async () => {
      await editRow('+1 juz');
      const amount = screen.getByLabelText('Amount (juz)');
      await userEvent.clear(amount);
      await userEvent.type(amount, '1.5');
      await userEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(updateEntry).toHaveBeenCalledWith({
        id: 'e1',
        data: { value: 30, note: 'Weekend catch-up', logged_unit: 'juz', logged_value: 1.5 },
      });
    });

    it('re-converts the amount when the unit is switched, rather than leaving the old number', async () => {
      await editRow('+1 juz');
      await userEvent.click(screen.getByRole('tab', { name: 'pages' }));
      expect(screen.getByLabelText('Amount (pages)')).toHaveValue(20);
    });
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

describe('GoalDetail for a longer goal', () => {
  // 90 days; 2026-11-17 is day 48
  const long = (overrides: Partial<GoalWithProgress> = {}) =>
    makeGoal({ start_date: '2026-10-01', end_date: '2026-12-29', target_value: 900, current_value: 500, expected_value: 480, on_track: true, ...overrides });

  it('runs the page over the goal dates', () => {
    renderDetail({ goal: long() });
    expect(screen.getByText('Quran · day 48 of 90')).toBeInTheDocument();
    expect(screen.getByText('On course to finish by Dec 29')).toBeInTheDocument();
    expect(screen.getByText(/^10 pages on Nov 17$/)).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /compared with your plan to reach 900 pages by Dec 29/ })).toBeInTheDocument();
    expect(screen.getByText('Oct 1')).toBeInTheDocument();
    expect(screen.getByText('Dec 29')).toBeInTheDocument();
    expect(screen.getAllByTestId('month-line')).toHaveLength(2);
    expect(screen.getByText('You')).toBeInTheDocument();
    expect(screen.getByText('Your plan')).toBeInTheDocument();
  });

  describe("someone else's chart", () => {
    const theirs = (overrides: Partial<GoalWithProgress> = {}) => ({ goal: long({ user_id: 'layla', ...overrides }), readOnly: true });

    it('names them on the line and on the plan', () => {
      renderDetail({ ...theirs(), variant: 'sheet', ownerName: 'Layla' });
      expect(screen.getByText('Layla')).toBeInTheDocument();
      expect(screen.getByText("Layla's plan")).toBeInTheDocument();
      expect(screen.queryByText('You')).not.toBeInTheDocument();
      expect(screen.queryByText('Your plan')).not.toBeInTheDocument();
      expect(screen.getByRole('img', { name: /compared with Layla's plan to reach 900 pages/ })).toBeInTheDocument();
    });

    it('finds the name itself when the screen does not pass one', () => {
      renderDetail({ ...theirs(), variant: 'panel' });
      expect(screen.getByText('Layla')).toBeInTheDocument();
      expect(screen.getByText("Layla's plan")).toBeInTheDocument();
    });

    it('says neither you nor a name for someone it does not know', () => {
      renderDetail(theirs({ user_id: 'gone' }));
      expect(screen.getByText('Progress')).toBeInTheDocument();
      expect(screen.getByText('Their plan')).toBeInTheDocument();
    });

    it('keeps the steady pace of a one-month goal', () => {
      renderDetail({ goal: makeGoal({ user_id: 'layla' }), readOnly: true });
      expect(screen.getByText('Layla')).toBeInTheDocument();
      expect(screen.getByText('Steady pace')).toBeInTheDocument();
    });
  });

  it('shows each month against its share', () => {
    renderDetail({ goal: long() });
    const card = screen.getByRole('region', { name: 'Month by month' });
    // The entries are both in November; October planned 31 days of 10
    expect(within(card).getByText('0 of 310')).toBeInTheDocument();
    expect(within(card).getByText('32 of 300')).toBeInTheDocument();
    expect(within(card).getByText('290 pages')).toBeInTheDocument();
  });

  it('has no month card or month lines for a one-month goal', () => {
    renderDetail();
    expect(screen.queryByRole('region', { name: 'Month by month' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('month-line')).not.toBeInTheDocument();
    expect(screen.getByText('Steady pace')).toBeInTheDocument();
  });

  it('shows the dates and plan, and no log button, before it starts', () => {
    renderDetail({ goal: long({ start_date: '2026-12-01', end_date: '2027-01-31', current_value: 0, expected_value: 14 }) });
    expect(screen.getByText('Quran · December 1 to January 31')).toBeInTheDocument();
    expect(screen.getByText('Starts in 14 days')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Log / })).not.toBeInTheDocument();
    expect(screen.queryByText(/ahead|behind/)).not.toBeInTheDocument();
    expect(screen.getByTestId('plan-line')).toBeInTheDocument();
  });

  it('says when an ended goal ended, with no log button', () => {
    renderDetail({ goal: long({ end_date: '2026-11-10', on_track: false }) });
    expect(screen.getByText('Quran · ended November 10')).toBeInTheDocument();
    expect(screen.getByText('Ended November 10')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Log / })).not.toBeInTheDocument();
  });

  it('draws a five-year goal with a manageable number of points', () => {
    renderDetail({ goal: long({ start_date: '2025-01-01', end_date: '2029-12-31' }) });
    const points = screen.getByTestId('plan-line').getAttribute('points')!.split(' ');
    expect(points.length).toBeLessThanOrEqual(182);
    expect(screen.getAllByTestId('month-line').length).toBeLessThanOrEqual(12);
  });
});

describe('GoalDetail with a schedule', () => {
  const long = { start_date: '2027-01-01', end_date: '2027-03-31', period_key: '2027-01', target_value: 600 };
  const phased = makeGoal({
    start_date: '2027-01-01',
    end_date: '2027-07-31',
    period_key: '2027-01',
    goal_type: 'measurement',
    unit: 'lbs',
    start_value: 158,
    target_value: 160,
    current_value: 153.6,
    expected_value: 154,
    percentage: 24,
    on_track: true,
    schedule: { front_load: 0, weekdays: null, month_amounts: null, days_off: [], phases: [{ until: '2027-03-31', reading: 150 }] },
  });

  it('opens the schedule from the month by month card', async () => {
    renderDetail({ goal: makeGoal(long), selectedDay: '2027-02-10' });
    await userEvent.click(screen.getByRole('button', { name: 'Schedule' }));
    expect(screen.getByTestId('goal-form')).toHaveTextContent('schedule');
  });

  it('offers no schedule on someone else\'s goal', () => {
    renderDetail({ goal: makeGoal(long), selectedDay: '2027-02-10', readOnly: true, variant: 'sheet' });
    expect(screen.queryByRole('button', { name: 'Schedule' })).not.toBeInTheDocument();
  });

  it('follows a goal that changes direction part by part', () => {
    renderDetail({ goal: phased, selectedDay: '2027-02-14' });
    expect(screen.getByText('Lower is better until Mar 31')).toBeInTheDocument();
    expect(screen.getByText('0.6 lbs a week')).toBeInTheDocument();
    expect(screen.getAllByTestId('turning-point')).toHaveLength(1);
    const parts = within(screen.getByRole('list', { name: 'Parts of this goal' })).getAllByRole('listitem');
    expect(parts[0]).toHaveTextContent('Down to 150 by Mar 313.6 lbs to go');
    expect(parts[0]).toHaveAttribute('aria-current', 'step');
    expect(parts[1]).toHaveTextContent('Up to 160 by Jul 31Starts April 1');
    expect(screen.queryByText('Month by month')).not.toBeInTheDocument();
  });

  it('says it is a rest day instead of ahead or behind', () => {
    // Mondays only; 2027-02-10 is a Wednesday
    const goal = makeGoal({ ...long, on_track: false, schedule: { front_load: 0, weekdays: [1], month_amounts: null, days_off: [], phases: [] } });
    renderDetail({ goal, selectedDay: '2027-02-10' });
    expect(screen.getByText('Rest day')).toBeInTheDocument();
    expect(screen.queryByText(/behind/)).not.toBeInTheDocument();
  });
});

it('keeps the turning point on the line of a long plan, and reads the scale in short numbers', () => {
  const goal = makeGoal({
    start_date: '2026-11-16',
    end_date: '2027-07-31',
    goal_type: 'measurement',
    unit: 'lbs',
    start_value: 158,
    target_value: 160,
    current_value: 154.6,
    expected_value: 155,
    percentage: 19,
    schedule: { front_load: 0, weekdays: null, month_amounts: null, days_off: [], phases: [{ until: '2027-03-31', reading: 150 }] },
  });
  const { container } = renderDetail({ goal, selectedDay: '2026-12-29' });
  const mark = screen.getByTestId('turning-point');
  const at = `${Number(mark.getAttribute('cx')).toFixed(1)},${Number(mark.getAttribute('cy')).toFixed(1)}`;
  expect(screen.getByTestId('plan-line').getAttribute('points')).toContain(at);
  expect([...container.querySelectorAll('svg text')].map((t) => t.textContent)).toEqual(['150', '155', '160']);
});

describe('a weight goal logged in calories', () => {
  const open = () => {
    entries = [
      changeEntry(-500, { id: 'c2', value: 179.2571 }),
      readingEntry(179.4, { id: 'r1', logged_for: '2027-01-03' }),
      changeEntry(200, { id: 'c1', value: 180.0571, logged_for: '2027-01-02' }),
    ];
    renderDetail({ goal: makeWeightGoal({ day_entries: [entries[0]] }), selectedDay: '2027-01-04' });
  };

  it('keeps the weight in pounds and says the rest in calories', () => {
    open();
    expect(screen.getByText('179.7')).toBeInTheDocument();
    expect(screen.getByText('485 calories behind')).toBeInTheDocument();
    expect(screen.getByText('This day: 500 calories down (plan 384)')).toBeInTheDocument();
    expect(screen.queryByRole('tablist', { name: 'Show in' })).not.toBeInTheDocument();
  });

  it('lists what was typed with the weight it led to, and marks weigh-ins', () => {
    open();
    expect(screen.getByText('500 calories down')).toHaveTextContent('500 calories down · Mon, Jan 4 · 179.3 pounds');
    expect(screen.getByText('200 calories up')).toBeInTheDocument();
    expect(screen.getByText('179.4 pounds')).toHaveTextContent('Sun, Jan 3 · Weigh-in');
  });

  it('edits a change as a change', async () => {
    open();
    await userEvent.click(screen.getAllByRole('button', { name: 'Edit entry' })[0]);
    const amount = screen.getByRole('spinbutton', { name: 'Amount (calories)' });
    expect(amount).toHaveValue(500);
    await userEvent.clear(amount);
    await userEvent.type(amount, '150');
    await userEvent.click(screen.getByRole('tab', { name: 'Up' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(updateEntry).toHaveBeenCalledWith({ id: 'c2', data: { change: 150, logged_unit: 'calories', note: undefined } }),
    );
  });
});

describe('GoalDetail looking ahead', () => {
  const behind = () => makeGoal({ current_value: 100, expected_value: 200, percentage: 33, on_track: false });

  it('says where the plan has the goal by then, not that it is behind or where it is heading', () => {
    renderDetail({ goal: behind(), selectedDay: '2026-11-20', future: true });
    expect(screen.getByText(/^Plan by Nov 20.*: 200 pages$/)).toBeInTheDocument();
    expect(screen.getByText('10 pages that day')).toBeInTheDocument();
    expect(screen.getByText('100 to be on pace')).toBeInTheDocument();
    expect(screen.queryByText(/behind|Needs|Finishes/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Log pages' })).toBeInTheDocument();
  });

  it('still says a finished goal is finished', () => {
    renderDetail({ goal: makeGoal({ current_value: 300, percentage: 100 }), selectedDay: '2026-11-20', future: true });
    expect(screen.getByText('Target reached')).toBeInTheDocument();
  });

  it('marks entries logged ahead, and offers no cheer for them', () => {
    entries = [{ ...pageEntries[0], id: 'later', logged_for: '2099-01-05' }, pageEntries[1]];
    renderDetail({ readOnly: true, variant: 'sheet' });
    expect(screen.getByText(/logged ahead/)).toBeInTheDocument();
    // Only the entry that has happened can be cheered
    expect(screen.getAllByRole('button', { name: /cheer/i })).toHaveLength(1);
  });
});

describe('where the unit switch goes', () => {
  const unitsOf = (...names: string[]) => ({
    id: 'c1',
    name: 'Reading',
    units: names.map((name, i) => ({ id: name, name, to_base: 1 + i * 15, is_main: i === 0, sort_order: i })),
  });
  const unitSwitch = () => screen.getByRole('tablist', { name: 'Show in' });
  /** The first line: the title with its buttons, or the phone's top bar */
  const topLine = () => screen.getByTestId('detail-top');

  it.each(['panel', 'sheet'] as const)('has a line of its own in the %s, so the title keeps its width', (variant) => {
    renderDetail({ goal: makeGoal({ category: unitsOf('pages', 'chapters') }), variant, onClose: vi.fn(), readOnly: variant === 'sheet' });
    expect(within(topLine()).getByRole('heading', { name: 'Read 300 pages' })).toBeInTheDocument();
    expect(within(topLine()).getByRole('button', { name: variant === 'panel' ? 'Delete goal' : 'Close' })).toBeInTheDocument();
    expect(topLine()).not.toContainElement(unitSwitch());
  });

  it('stays in the top bar of a phone for two short units', () => {
    renderDetail({ goal: makeGoal({ category: unitsOf('pages', 'chapters') }) });
    expect(topLine()).toContainElement(unitSwitch());
  });

  it.each([
    ['three units', ['pages', 'chapters', 'audiobook hours']],
    ['two long ones', ['pages', 'audiobook hours']],
  ])('leaves the top bar for %s, which would push Edit and Delete off the screen', (_, names) => {
    renderDetail({ goal: makeGoal({ category: unitsOf(...names) }) });
    expect(topLine()).not.toContainElement(unitSwitch());
    expect(within(topLine()).getByRole('button', { name: 'Edit goal' })).toBeInTheDocument();
    expect(within(topLine()).getByRole('button', { name: 'Delete goal' })).toBeInTheDocument();
  });
});
