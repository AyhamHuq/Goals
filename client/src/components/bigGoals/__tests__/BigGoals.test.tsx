import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { addDays, format } from 'date-fns';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BigGoal, BigGoalDetail, Category } from '../../../types';
import { makeGoal } from '../../../test/makeGoal';

const getBigGoals = vi.fn();
const getBigGoal = vi.fn();
const createBigGoal = vi.fn();
const updateBigGoal = vi.fn();
const deleteBigGoal = vi.fn();
const createGoal = vi.fn();
const proposeGoalType = vi.fn();
const getCategories = vi.fn();
const user = vi.fn();

vi.mock('../../../api/bigGoals', () => ({
  getBigGoals: (...a: unknown[]) => getBigGoals(...a),
  getBigGoal: (...a: unknown[]) => getBigGoal(...a),
  createBigGoal: (...a: unknown[]) => createBigGoal(...a),
  updateBigGoal: (...a: unknown[]) => updateBigGoal(...a),
  deleteBigGoal: (...a: unknown[]) => deleteBigGoal(...a),
}));
vi.mock('../../../api/goals', () => ({ createGoal: (...a: unknown[]) => createGoal(...a) }));
vi.mock('../../../api/categories', () => ({
  getCategories: () => getCategories(),
  proposeGoalType: (...a: unknown[]) => proposeGoalType(...a),
}));
vi.mock('../../../context/UserContext', () => ({ useUserContext: () => ({ selectedUser: user() }) }));
const today = format(new Date(), 'yyyy-MM-dd');
vi.mock('../../../context/PeriodContext', () => ({
  usePeriodContext: () => ({ selectedDay: today, periodKey: today.slice(0, 7), isToday: true }),
}));
vi.mock('../../Toast', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('../../shell/shell', () => ({ useIsDesktop: () => false, useShell: () => ({}) }));
// Not what is under test
vi.mock('../../dashboard/GoalCard', () => ({
  default: ({ goal, onOpen }: { goal: { id: string; title: string }; onOpen: (id: string) => void }) => (
    <button onClick={() => onOpen(goal.id)}>{`card:${goal.title}`}</button>
  ),
}));
vi.mock('../../progress/GoalDetail', () => ({ default: ({ goal }: { goal: { title: string } }) => <div>{`detail:${goal.title}`}</div> }));
vi.mock('../../goals/GoalFormDialog', () => ({ default: () => <div>workshop</div> }));

import BigGoalDialog from '../BigGoalDialog';
import BigGoalPage from '../BigGoalPage';
import BigGoalsStrip from '../BigGoalsStrip';

const day = (offset: number) => format(addDays(new Date(), offset), 'yyyy-MM-dd');

const bigGoal = (over: Partial<BigGoal> = {}): BigGoal => ({
  id: 'b1',
  user_id: 'me',
  title: 'Run a sub-20 5K',
  note: 'Beat my best',
  target_date: day(110),
  achieved_on: null,
  goal_count: 2,
  ...over,
});

const fitness: Category = {
  id: 'fit',
  name: 'Fitness',
  icon: 'pulse',
  sort_order: 0,
  goal_type: 'accumulation',
  units: [{ id: 'u', name: 'minutes', to_base: 1, is_main: true, sort_order: 0 }],
  goals_this_month: 0,
};

function Where() {
  return <div data-testid="where">{useLocation().search}</div>;
}

function show(ui: React.ReactElement, url = '/dashboard') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        {ui}
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  user.mockReturnValue({ id: 'me', group_id: 'grp', role: 'member' });
  getCategories.mockResolvedValue([fitness]);
  createBigGoal.mockResolvedValue(bigGoal());
  createGoal.mockResolvedValue({});
  updateBigGoal.mockResolvedValue(bigGoal());
  proposeGoalType.mockImplementation(async (input: { name: string }) => ({ category: { id: `new-${input.name}` }, status: 'pending' }));
});

describe('BigGoalsStrip', () => {
  it('lists big goals, with achieved ones from before today behind a toggle, and opens one', async () => {
    getBigGoals.mockResolvedValue([
      bigGoal(),
      bigGoal({ id: 'b2', title: 'Memorise Al-Kahf', goal_count: 0, target_date: null }),
      bigGoal({ id: 'b5', title: 'Read more', goals_end_on: day(-1) }),
      bigGoal({ id: 'b3', title: 'Done today', achieved_on: today }),
      bigGoal({ id: 'b4', title: 'Done before', achieved_on: day(-1) }),
    ]);
    show(<BigGoalsStrip userId="me" />);
    const strip = await screen.findByRole('region', { name: 'Big goals' });
    expect(within(strip).getByRole('button', { name: /Run a sub-20 5K\s*By .* · 2 smaller goals/ })).toBeInTheDocument();
    expect(within(strip).getByRole('button', { name: /Memorise Al-Kahf\s*Keeping it in sight/ })).toBeInTheDocument();
    expect(within(strip).getByRole('button', { name: /Read more\s*Its smaller goals have ended/ })).toBeInTheDocument();
    expect(within(strip).getByText('Done today')).toBeInTheDocument();
    expect(within(strip).queryByText('Done before')).not.toBeInTheDocument();
    await userEvent.click(within(strip).getByRole('button', { name: 'Achieved (1)' }));
    expect(within(strip).getByText('Done before')).toBeInTheDocument();
    await userEvent.click(within(strip).getByRole('button', { name: /Memorise Al-Kahf/ }));
    expect(screen.getByTestId('where')).toHaveTextContent('?big=b2');
  });

  it('is nothing without any', async () => {
    getBigGoals.mockResolvedValue([]);
    show(<BigGoalsStrip userId="me" />);
    await waitFor(() => expect(getBigGoals).toHaveBeenCalledWith('me'));
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
  });
});

describe('BigGoalDialog', () => {
  it('is not thrown away by a click outside once something is typed', async () => {
    const onClose = vi.fn();
    show(<BigGoalDialog userId="me" onClose={onClose} onSaved={vi.fn()} />);
    await userEvent.type(screen.getAllByRole('textbox')[0], 'Run');
    fireEvent.click(document.querySelector('.MuiDialog-container')!);
    expect(onClose).not.toHaveBeenCalled();
  });

  const open = () => {
    const onSaved = vi.fn();
    show(<BigGoalDialog userId="me" onClose={vi.fn()} onSaved={onSaved} />);
    return onSaved;
  };
  const name = async (title: string) => userEvent.type(screen.getByLabelText('Goal'), title);

  it('needs a name', async () => {
    open();
    await userEvent.click(screen.getByRole('button', { name: 'Next: smaller goals' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Name your big goal.');
  });

  it('keeps one in sight with no smaller goals', async () => {
    const onSaved = open();
    await name('Memorise Surah Al-Kahf');
    await userEvent.click(screen.getByRole('radio', { name: /Just keep it in sight/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Add to Today' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith('b1', false));
    expect(createBigGoal.mock.calls[0][0]).toEqual({ title: 'Memorise Surah Al-Kahf', note: null, target_date: null, goals: [] });
    expect(proposeGoalType).not.toHaveBeenCalled();
  });

  it("suggests smaller goals, leaves the person's reading to them, and proposes new types first", async () => {
    const onSaved = open();
    await name('Run a sub-20 5K');
    await userEvent.click(screen.getByRole('button', { name: 'Next: smaller goals' }));
    expect(await screen.findByText(/Ideas for a faster 5K, from now to /)).toBeInTheDocument();
    expect(screen.getByRole('note')).toHaveTextContent('Running and 5K time are new types for your group.');
    expect(screen.getByLabelText('Bring your time down: from')).toHaveValue('');
    expect(screen.getByLabelText('Bring your time down: to')).toHaveValue('20');
    expect(screen.getByRole('checkbox', { name: 'Get stronger' })).not.toBeChecked();

    const create = screen.getByRole('button', { name: 'Create with 2 smaller goals' });
    await userEvent.click(create);
    expect(screen.getByRole('alert')).toHaveTextContent('Fill in the numbers, or untick this one.');
    expect(proposeGoalType).not.toHaveBeenCalled();

    await userEvent.type(screen.getByLabelText('Bring your time down: from'), '24.5');
    await userEvent.click(create);
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith('b1', true));
    expect(proposeGoalType.mock.calls.map((c) => c[0])).toEqual([
      { name: 'Running', icon: 'pulse', goal_type: 'accumulation', units: [{ name: 'miles' }] },
      { name: '5K time', icon: 'pulse', goal_type: 'measurement', units: [{ name: 'minutes' }] },
    ]);
    expect(createBigGoal.mock.calls[0][0].goals).toEqual([
      expect.objectContaining({ category_id: 'new-Running', title: 'Run 15 miles a week', target_value: 15, frequency_type: 'weekly', start_date: today }),
      expect.objectContaining({ category_id: 'new-5K time', title: 'Get my 5K to 20 min', start_value: 24.5, target_value: 20 }),
    ]);
  });

  it('says which type could not be proposed', async () => {
    proposeGoalType.mockRejectedValue({ isAxiosError: true, response: { data: { error: 'A goal type with that name already exists' } } });
    open();
    await name('Run a 5K');
    await userEvent.click(screen.getByRole('button', { name: 'Next: smaller goals' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Create with 1 smaller goal' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Running: A goal type with that name already exists. Untick it to go on.');
    expect(createBigGoal).not.toHaveBeenCalled();
  });

  it('does not propose a type twice when saving is tried again', async () => {
    createBigGoal.mockRejectedValueOnce(new Error('offline'));
    const onSaved = open();
    await name('Run a 5K');
    await userEvent.click(screen.getByRole('button', { name: 'Next: smaller goals' }));
    const create = await screen.findByRole('button', { name: 'Create with 1 smaller goal' });
    await userEvent.click(create);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    await userEvent.click(create);
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(proposeGoalType).toHaveBeenCalledTimes(1);
  });

  it('offers only "Add your own" for a title with nothing to suggest', async () => {
    open();
    await name('Learn Arabic');
    await userEvent.click(screen.getByRole('button', { name: 'Next: smaller goals' }));
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add to Today' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '+ Add your own' }));
    expect(screen.getByText('workshop')).toBeInTheDocument();
  });
});

describe('BigGoalPage', () => {
  const detail = (over: Partial<BigGoalDetail> = {}): BigGoalDetail => ({
    ...bigGoal(),
    goals: [
      makeGoal({ id: 'on', title: 'Miles', start_date: day(-10), end_date: day(100), on_track: true, expected_value: 1 }),
      makeGoal({ id: 'off', title: 'Time', start_date: day(-10), end_date: day(100), on_track: false, expected_value: 500 }),
      makeGoal({ id: 'later', title: 'Later', start_date: day(20), end_date: day(100) }),
    ],
    ...over,
  });
  const openPage = (data: BigGoalDetail) => {
    getBigGoal.mockResolvedValue(data);
    show(<BigGoalPage id="b1" />, '/dashboard?big=b1');
    return screen.findByRole('heading', { level: 1, name: data.title });
  };

  it('says why, how long is left and how many smaller goals are on pace, with no sum of them', async () => {
    await openPage(detail());
    expect(screen.getByText('Beat my best')).toBeInTheDocument();
    expect(screen.getByText('110 days left')).toBeInTheDocument();
    expect(screen.getByText('1 of 2 smaller goals on pace')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'card:Miles' })).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Coming up' })).getByText('Later')).toBeInTheDocument();
    expect(screen.queryByText(/%/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'card:Miles' }));
    expect(screen.getByText('detail:Miles')).toBeInTheDocument();
    expect(screen.getByTestId('where')).toHaveTextContent('?big=b1&goal=on');
  });

  it('is marked achieved today, and that can be undone', async () => {
    await openPage(detail());
    await userEvent.click(screen.getByRole('button', { name: 'Mark as achieved' }));
    expect(updateBigGoal).toHaveBeenCalledWith('b1', { achieved_on: today });
  });

  it('offers Undo once achieved', async () => {
    await openPage(detail({ achieved_on: today }));
    expect(screen.getByText(/^Achieved on /)).toBeInTheDocument();
    expect(screen.queryByText('110 days left')).not.toBeInTheDocument();
    expect(screen.queryByText("You decide when it's done.")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(updateBigGoal).toHaveBeenCalledWith('b1', { achieved_on: null });
  });

  it('keeps one without smaller goals in sight, and can split it later', async () => {
    await openPage(detail({ goals: [], goal_count: 0 }));
    expect(screen.getByText("Nothing to log, no reminders, and it doesn't count in your pace.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Split it into smaller goals' }));
    await userEvent.type(await screen.findByLabelText('Bring your time down: from'), '25');
    await userEvent.click(screen.getByRole('button', { name: 'Create with 2 smaller goals' }));
    await waitFor(() => expect(createGoal).toHaveBeenCalledTimes(2));
    expect(createGoal.mock.calls[0][0]).toMatchObject({ big_goal_id: 'b1' });
    expect(createBigGoal).not.toHaveBeenCalled();
  });

  it('says what to do next once every smaller goal has ended', async () => {
    await openPage(detail({ goals: [makeGoal({ id: 'done', title: 'Miles', start_date: day(-40), end_date: day(-1) })] }));
    expect(screen.queryByRole('region', { name: 'Smaller goals' })).not.toBeInTheDocument();
    expect(screen.getByText(/^Its smaller goals have ended\./)).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Ended' })).getByText('Miles')).toBeInTheDocument();
  });

  it('asks before deleting, then goes back to Today', async () => {
    deleteBigGoal.mockResolvedValue(undefined);
    await openPage(detail());
    await userEvent.click(screen.getByRole('button', { name: 'Delete big goal' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Its smaller goals and their entries stay.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe(''));
  });

  it("is read only for someone else's", async () => {
    await openPage(detail({ user_id: 'layla' }));
    for (const name of ['Edit big goal', 'Delete big goal', 'Mark as achieved', '+ Add a smaller goal']) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
  });
});
