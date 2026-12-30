import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { Category, Goal } from '../../../types';

const h = vi.hoisted(() => ({ desktop: false }));
const selectedUser = vi.fn();
const getCategories = vi.fn();
const proposeGoalType = vi.fn();
const proposeUnit = vi.fn();
const createGoal = vi.fn();
const updateGoal = vi.fn();
const showToast = vi.fn();
const getGoals = vi.fn();
const getRecentPace = vi.fn();
const getProgress = vi.fn();
const getSeasons = vi.fn();
vi.mock('../../../api/seasons', () => ({ getSeasons: () => getSeasons() }));

vi.mock('../../shell/shell', () => ({ useIsDesktop: () => h.desktop, useShell: () => ({}) }));
vi.mock('../../../context/UserContext', () => ({
  useUserContext: () => ({ selectedUser: selectedUser() }),
}));
vi.mock('../../Toast', () => ({ useToast: () => ({ showToast }) }));
vi.mock('../../../api/categories', () => ({
  getCategories: () => getCategories(),
  proposeGoalType: (...a: unknown[]) => proposeGoalType(...a),
  proposeUnit: (...a: unknown[]) => proposeUnit(...a),
}));
vi.mock('../../../api/goals', () => ({
  createGoal: (...a: unknown[]) => createGoal(...a),
  updateGoal: (...a: unknown[]) => updateGoal(...a),
  getGoals: (...a: unknown[]) => getGoals(...a),
  getRecentPace: (...a: unknown[]) => getRecentPace(...a),
}));
vi.mock('../../../api/progress', () => ({ getProgress: (...a: unknown[]) => getProgress(...a) }));

import GoalFormDialog from '../GoalFormDialog';

const unit = (id: string, name: string, to_base: number | null, is_main = false) => ({
  id,
  name,
  to_base,
  is_main,
  sort_order: 0,
});

const quran: Category = {
  id: 'c-quran',
  name: 'Quran',
  icon: 'book',
  sort_order: 0,
  goal_type: 'accumulation',
  units: [unit('q1', 'pages', 1, true), unit('q2', 'juz', 20)],
  goals_this_month: 3,
};
const weight: Category = {
  id: 'c-weight',
  name: 'Weight',
  icon: 'scale',
  sort_order: 1,
  goal_type: 'measurement',
  units: [unit('w1', 'lbs', 1, true), unit('w2', 'kg', 2.2)],
  goals_this_month: 1,
};
const reading: Category = {
  id: 'c-reading',
  name: 'Reading',
  icon: 'bookmark',
  sort_order: 2,
  goal_type: 'accumulation',
  units: [unit('r1', 'pages', 1, true)],
  goals_this_month: 0,
};

function renderForm(props: Partial<React.ComponentProps<typeof GoalFormDialog>> = {}) {
  const onClose = vi.fn();
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <GoalFormDialog open onClose={onClose} userId="u1" periodKey="2026-11" {...props} />
    </QueryClientProvider>,
  );
  return { onClose };
}

const MEMBER = { id: 'u1', group_id: 'g1', display_name: 'Sara', role: 'member' };
const ADMIN = { id: 'u1', group_id: 'g1', display_name: 'Omar', role: 'admin' };

async function pickType(name: RegExp | string) {
  await userEvent.click(
    await screen.findByRole('button', {
      name: typeof name === 'string' ? new RegExp(`^${name}`) : name,
    }),
  );
}

beforeEach(() => {
  [
    selectedUser,
    getCategories,
    proposeGoalType,
    proposeUnit,
    createGoal,
    updateGoal,
    showToast,
    getGoals,
    getRecentPace,
    getProgress,
  ].forEach((m) => m.mockReset());
  h.desktop = false;
  selectedUser.mockReturnValue(MEMBER);
  getCategories.mockResolvedValue([quran, weight, reading]);
  createGoal.mockResolvedValue({ id: 'g-new' });
  updateGoal.mockResolvedValue({ id: 'g1' });
  getGoals.mockResolvedValue([]);
  getRecentPace.mockResolvedValue({ days: 28, per_day: null, unit: 'pages' });
  getProgress.mockResolvedValue([]);
  getSeasons.mockReset();
  getSeasons.mockResolvedValue([]);
});

describe('New goal on a phone: an approved type and unit', () => {
  it('lists the group types with their units, then a dashed propose card', async () => {
    renderForm();
    expect(await screen.findByRole('heading', { name: 'What are you working toward?' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Qurans*pages · juz/ })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /^Weights*Latest reading · lbs · kg/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /^Propose a types*An admin approves it/ }),
    ).toBeInTheDocument();
  });

  it('creates the goal at once, without proposing anything', async () => {
    const { onClose } = renderForm();
    await pickType('Quran');

    expect(screen.getByRole('heading', { name: 'How much, and by when?' })).toBeInTheDocument();
    expect(screen.getByText('1 juz = 20 pages')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Name your goal (optional)'), 'Finish Al-Baqarah');
    await userEvent.type(screen.getByLabelText('Target for November'), '300');
    await userEvent.click(screen.getByRole('radio', { name: 'juz' }));
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Create goal' }));

    await waitFor(() => expect(createGoal).toHaveBeenCalledTimes(1));
    expect(createGoal).toHaveBeenCalledWith({
      user_id: 'u1',
      category_id: 'c-quran',
      period_key: '2026-11',
      title: 'Finish Al-Baqarah',
      target_value: 300,
      unit: 'juz',
      frequency_type: 'total',
      goal_type: 'accumulation',
    });
    expect(proposeGoalType).not.toHaveBeenCalled();
    expect(proposeUnit).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith(expect.objectContaining({ message: 'Goal created!' }));
  });

  it('defaults to the main unit and relabels the target for daily and weekly goals', async () => {
    renderForm();
    await pickType('Quran');
    expect(screen.getByRole('radio', { name: 'pages' })).toHaveAttribute('aria-checked', 'true');

    await userEvent.click(screen.getByRole('tab', { name: 'Daily' }));
    expect(screen.getByLabelText('Target per day')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Weekly' }));
    await userEvent.type(screen.getByLabelText('Target per week'), '50');
    await userEvent.click(screen.getByRole('button', { name: 'Create goal' }));

    await waitFor(() => expect(createGoal).toHaveBeenCalled());
    expect(createGoal.mock.calls[0][0]).toMatchObject({
      frequency_type: 'weekly',
      target_value: 50,
      unit: 'pages',
    });
  });

  it('asks for a start value and a target for a latest-reading type, with no How often', async () => {
    renderForm();
    await pickType('Weight');

    expect(screen.queryByRole('tab', { name: 'Daily' })).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Starting at'), '192');
    await userEvent.type(screen.getByLabelText('Target by Nov 30'), '185');
    expect(
      screen.getByText(/Going down counts as progress, because your target is below your start/),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Create goal' }));

    await waitFor(() => expect(createGoal).toHaveBeenCalled());
    expect(createGoal.mock.calls[0][0]).toMatchObject({
      category_id: 'c-weight',
      goal_type: 'measurement',
      start_value: 192,
      target_value: 185,
      frequency_type: 'total',
      unit: 'lbs',
    });
  });

  it('does not save without a target, and says why', async () => {
    renderForm();
    await pickType('Quran');
    await userEvent.click(screen.getByRole('button', { name: 'Create goal' }));
    expect(await screen.findByText('Enter a number above zero.')).toBeInTheDocument();
    expect(createGoal).not.toHaveBeenCalled();
  });

  it('drops a message once its field is changed', async () => {
    renderForm();
    await pickType('Quran');
    await userEvent.click(screen.getByRole('button', { name: 'Create goal' }));
    await screen.findByText('Enter a number above zero.');
    await userEvent.type(screen.getByLabelText('Target for November'), '5');
    expect(screen.queryByText('Enter a number above zero.')).not.toBeInTheDocument();
  });

  it('closes on Escape while empty, and then only steps back, never on a click outside', async () => {
    const { onClose } = renderForm();
    await pickType('Quran');
    fireEvent.click(document.querySelector('.MuiDialog-container')!);
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('heading', { name: 'What are you working toward?' })).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('goes back to the type list with Change', async () => {
    renderForm();
    await pickType('Quran');
    await userEvent.click(screen.getByRole('button', { name: 'Change' }));
    expect(screen.getByRole('heading', { name: 'What are you working toward?' })).toBeInTheDocument();
  });

  it('shows the server message when the goal cannot be saved', async () => {
    createGoal.mockRejectedValue(
      Object.assign(new Error('400'), {
        isAxiosError: true,
        response: { status: 400, data: { error: 'Unknown unit for this goal type' } },
      }),
    );
    const { onClose } = renderForm();
    await pickType('Quran');
    await userEvent.type(screen.getByLabelText('Target for November'), '300');
    await userEvent.click(screen.getByRole('button', { name: 'Create goal' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Unknown unit for this goal type');
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('New goal: proposing a type', () => {
  async function proposeSwimming() {
    renderForm();
    await userEvent.click(await screen.findByRole('button', { name: /^Propose a type/ }));
    expect(screen.getByRole('heading', { name: 'Propose a type' })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Type name'), 'Swimming');
    await userEvent.click(screen.getByRole('radio', { name: 'Waves' }));
    await userEvent.type(screen.getByLabelText('Main unit'), 'laps');
    await userEvent.click(screen.getByRole('button', { name: '+ Add another unit' }));
    await userEvent.type(screen.getByLabelText('Unit name'), 'meters');
    await userEvent.type(screen.getByLabelText('How many meters in 1 laps'), '25');
  }

  it('says rates can be approximate rather than exact', async () => {
    renderForm();
    await userEvent.click(await screen.findByRole('button', { name: /^Propose a type/ }));
    expect(
      screen.getByText(/Rates can be approximate, like 1 lecture ≈ 3 hours/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/convert exactly/)).not.toBeInTheDocument();
  });

  it('proposes the type first, then creates the goal on it, for a member', async () => {
    proposeGoalType.mockResolvedValue({ category: { id: 'c-swim' }, status: 'pending' });
    await proposeSwimming();
    await userEvent.click(screen.getByRole('button', { name: 'Continue to goal details' }));

    expect(screen.getByText('New type · needs approval')).toBeInTheDocument();
    expect(screen.getByRole('note')).toHaveTextContent(
      'Swimming is a new type, so an admin needs to approve it.',
    );
    expect(screen.getByRole('note')).toHaveTextContent("you can start logging once it's approved");
    expect(screen.queryByRole('button', { name: '+ New unit' })).not.toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Target for November'), '40');
    await userEvent.type(screen.getByLabelText('Name your goal (optional)'), 'Swim 40 laps');
    await userEvent.click(screen.getByRole('button', { name: 'Create and send for approval' }));

    await waitFor(() => expect(createGoal).toHaveBeenCalled());
    expect(proposeGoalType).toHaveBeenCalledWith({
      name: 'Swimming',
      icon: 'wave',
      goal_type: 'accumulation',
      units: [{ name: 'laps' }, { name: 'meters', to_base: 0.04 }],
    });
    expect(proposeGoalType.mock.invocationCallOrder[0]).toBeLessThan(
      createGoal.mock.invocationCallOrder[0],
    );
    expect(createGoal).toHaveBeenCalledWith(
      expect.objectContaining({
        category_id: 'c-swim',
        unit: 'laps',
        title: 'Swim 40 laps',
        target_value: 40,
      }),
    );
    expect(showToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringMatching(/wait for an admin/) }),
    );
  });

  it('lets an admin create it without asking for approval', async () => {
    selectedUser.mockReturnValue(ADMIN);
    proposeGoalType.mockResolvedValue({ category: { id: 'c-swim' }, status: 'approved' });
    await proposeSwimming();
    await userEvent.click(screen.getByRole('button', { name: 'Continue to goal details' }));

    expect(screen.queryByRole('note')).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Target for November'), '40');
    await userEvent.click(screen.getByRole('button', { name: 'Create goal' }));
    await waitFor(() => expect(createGoal).toHaveBeenCalled());
    expect(proposeGoalType).toHaveBeenCalledTimes(1);
  });

  it('will not continue with an unnamed main unit', async () => {
    renderForm();
    await userEvent.click(await screen.findByRole('button', { name: /^Propose a type/ }));
    await userEvent.type(screen.getByLabelText('Type name'), 'Swimming');
    await userEvent.click(screen.getByRole('button', { name: 'Continue to goal details' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Name the main unit.');
    expect(screen.queryByText('How much, and by when?')).not.toBeInTheDocument();
  });

  it('shows the 409 message when the name is taken, and does not create the goal', async () => {
    proposeGoalType.mockRejectedValue(
      Object.assign(new Error('409'), {
        isAxiosError: true,
        response: { status: 409, data: { error: 'A goal type with that name already exists' } },
      }),
    );
    await proposeSwimming();
    await userEvent.click(screen.getByRole('button', { name: 'Continue to goal details' }));
    await userEvent.type(screen.getByLabelText('Target for November'), '40');
    await userEvent.click(screen.getByRole('button', { name: 'Create and send for approval' }));

    expect(
      await screen.findByText('A goal type with that name already exists'),
    ).toBeInTheDocument();
    expect(createGoal).not.toHaveBeenCalled();
  });

  it('does not propose the type twice when saving the goal is retried', async () => {
    proposeGoalType.mockResolvedValue({ category: { id: 'c-swim' }, status: 'pending' });
    createGoal.mockRejectedValueOnce(new Error('network')).mockResolvedValue({ id: 'g-new' });
    await proposeSwimming();
    await userEvent.click(screen.getByRole('button', { name: 'Continue to goal details' }));
    await userEvent.type(screen.getByLabelText('Target for November'), '40');

    await userEvent.click(screen.getByRole('button', { name: 'Create and send for approval' }));
    await screen.findByText('Failed to save goal. Please try again.');
    await userEvent.click(screen.getByRole('button', { name: 'Create and send for approval' }));

    await waitFor(() => expect(createGoal).toHaveBeenCalledTimes(2));
    expect(proposeGoalType).toHaveBeenCalledTimes(1);
  });
});

describe('New goal: adding a unit to an approved type', () => {
  async function startNewUnit() {
    renderForm();
    await pickType('Quran');
    await userEvent.type(screen.getByLabelText('Target for November'), '10');
    await userEvent.click(screen.getByRole('button', { name: '+ New unit' }));
    await userEvent.type(screen.getByLabelText('Unit name'), 'hizb');
    await userEvent.type(screen.getByLabelText('How many pages in 1 hizb'), '10');
  }

  it('turns "1 hizb = 10 pages" into a rate, proposes the unit, then creates the goal in it', async () => {
    proposeUnit.mockResolvedValue({ unit: { id: 'new' }, status: 'pending' });
    await startNewUnit();

    expect(
      screen.getByText('So 1 juz = 2 hizb. Logs in any of these units convert automatically.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('note')).toHaveTextContent(
      'The unit hizb is new, so an admin needs to approve it.',
    );
    expect(screen.getByRole('radio', { name: 'hizb · new' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Create and send for approval' }));

    await waitFor(() => expect(createGoal).toHaveBeenCalled());
    expect(proposeUnit).toHaveBeenCalledWith('c-quran', { name: 'hizb', to_base: 10 });
    expect(createGoal).toHaveBeenCalledWith(
      expect.objectContaining({ category_id: 'c-quran', unit: 'hizb', target_value: 10 }),
    );
    expect(proposeGoalType).not.toHaveBeenCalled();
  });

  it('can compare the new unit with any existing unit: 1 hizb = 0.5 juz is 10 pages', async () => {
    proposeUnit.mockResolvedValue({ unit: { id: 'new' }, status: 'pending' });
    renderForm();
    await pickType('Quran');
    await userEvent.type(screen.getByLabelText('Target for November'), '10');
    await userEvent.click(screen.getByRole('button', { name: '+ New unit' }));
    await userEvent.type(screen.getByLabelText('Unit name'), 'hizb');
    await userEvent.selectOptions(screen.getByLabelText('Existing unit'), 'juz');
    await userEvent.type(screen.getByLabelText('How many juz in 1 hizb'), '0.5');
    await userEvent.click(screen.getByRole('button', { name: 'Create and send for approval' }));

    await waitFor(() => expect(proposeUnit).toHaveBeenCalled());
    expect(proposeUnit).toHaveBeenCalledWith('c-quran', { name: 'hizb', to_base: 10 });
  });

  it('refuses a unit the type already has, ignoring case', async () => {
    renderForm();
    await pickType('Quran');
    await userEvent.type(screen.getByLabelText('Target for November'), '10');
    await userEvent.click(screen.getByRole('button', { name: '+ New unit' }));
    await userEvent.type(screen.getByLabelText('Unit name'), 'Juz');
    await userEvent.type(screen.getByLabelText('How many pages in 1 Juz'), '20');
    await userEvent.click(screen.getByRole('button', { name: 'Create and send for approval' }));
    expect(await screen.findByText('Juz is already a unit of Quran.')).toBeInTheDocument();
    expect(proposeUnit).not.toHaveBeenCalled();
  });

  it('shows the plain CTA to an admin, whose units are approved at once', async () => {
    selectedUser.mockReturnValue(ADMIN);
    proposeUnit.mockResolvedValue({ unit: { id: 'new' }, status: 'approved' });
    await startNewUnit();
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Create goal' }));
    await waitFor(() => expect(createGoal).toHaveBeenCalled());
    expect(proposeUnit).toHaveBeenCalledTimes(1);
  });

  it('words the notice without a unit name yet, and keeps the unit as typed', async () => {
    renderForm();
    await pickType('Quran');
    await userEvent.click(screen.getByRole('button', { name: '+ New unit' }));
    expect(screen.getByRole('note')).toHaveTextContent(
      "New units need an admin's approval. Your goal shows on Today right away",
    );
    expect(screen.getByRole('note')).not.toHaveTextContent('This new unit');
    await userEvent.type(screen.getByLabelText('Unit name'), 'km');
    expect(screen.getByRole('note')).toHaveTextContent(
      'The unit km is new, so an admin needs to approve it.',
    );
  });

  it('picking another unit drops the new one', async () => {
    await startNewUnit();
    await userEvent.click(screen.getByRole('radio', { name: 'juz' }));
    expect(screen.queryByRole('region', { name: 'New unit' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create goal' })).toBeInTheDocument();
  });
});

describe('Edit goal', () => {
  const goal: Goal = {
    id: 'g1',
    user_id: 'u1',
    category_id: 'c-quran',
    period_key: '2026-11',
    start_date: '2026-11-01',
    end_date: '2026-11-30',
    schedule: null,
    season_id: null,
    title: 'Read 300 pages',
    target_value: 300,
    unit: 'pages',
    frequency_type: 'total',
    goal_type: 'accumulation',
    start_value: null,
    status: 'active',
    is_archived: false,
    created_at: '',
    updated_at: '',
  };

  it('opens on the review, with each choice as a row', async () => {
    renderForm({ goal });
    expect(await screen.findByRole('heading', { name: "Here's your plan" })).toBeInTheDocument();
    expect(screen.getByDisplayValue('Read 300 pages')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^What\s*Quran/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^How much\s*300 pages/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^When\s*Nov 1 to 30\s*30 days/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument();
  });

  it('changes the amount from its row, offering no new units', async () => {
    renderForm({ goal });
    await userEvent.click(await screen.findByRole('button', { name: /^How much/ }));
    expect(screen.getByLabelText('Target for November')).toHaveValue('300');
    expect(screen.getByRole('radio', { name: 'pages' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.queryByRole('button', { name: '+ New unit' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('heading', { name: "Here's your plan" })).toBeInTheDocument();
  });

  it('saves the change with an update, without dates that did not change', async () => {
    renderForm({ goal });
    await userEvent.click(await screen.findByRole('button', { name: /^How much/ }));
    const target = screen.getByLabelText('Target for November');
    await userEvent.clear(target);
    await userEvent.type(target, '15');
    await userEvent.click(screen.getByRole('radio', { name: 'juz' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(updateGoal).toHaveBeenCalled());
    expect(updateGoal).toHaveBeenCalledWith(
      'g1',
      expect.objectContaining({ category_id: 'c-quran', unit: 'juz', target_value: 15 }),
    );
    expect(updateGoal.mock.calls[0][1]).not.toHaveProperty('start_date');
    expect(updateGoal.mock.calls[0][1]).not.toHaveProperty('period_key');
    expect(createGoal).not.toHaveBeenCalled();
  });

  it('lists approved types only, with no propose card', async () => {
    renderForm({ goal });
    await userEvent.click(await screen.findByRole('button', { name: /^What/ }));
    expect(screen.getByRole('button', { name: /^Reading/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Propose a type/ })).not.toBeInTheDocument();
  });

  it('moves a not-approved goal to another type with a new target', async () => {
    renderForm({
      goal: { ...goal, category_id: 'c-gone', unit: 'books', status: 'rejected', target_value: 4 },
      moveTo: { category_id: 'c-reading', unit: 'pages' },
    });
    const target = await screen.findByLabelText('Target for November');
    expect(target).toHaveValue('');
    expect(screen.getByRole('radio', { name: 'pages' })).toHaveAttribute('aria-checked', 'true');
    await userEvent.type(target, '400');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(updateGoal).toHaveBeenCalled());
    expect(updateGoal).toHaveBeenCalledWith(
      'g1',
      expect.objectContaining({ category_id: 'c-reading', unit: 'pages', target_value: 400 }),
    );
  });

  it('opens on the type list for "Another type…"', async () => {
    renderForm({ goal: { ...goal, status: 'rejected' }, startAtPick: true });
    expect(await screen.findByRole('heading', { name: 'What are you working toward?' })).toBeInTheDocument();
  });
});

describe('New goal on desktop', () => {
  beforeEach(() => {
    h.desktop = true;
  });

  it('starts on the types, with the steps beside them', async () => {
    renderForm();
    const nav = await screen.findByRole('navigation', { name: 'Steps' });
    expect(within(nav).getByRole('button', { name: /What/ })).toHaveAttribute('aria-current', 'step');
    expect(within(nav).getByRole('button', { name: /Check your plan/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create goal' })).not.toBeInTheDocument();
  });

  it('shows what is chosen so far in the rail, and goes back from it', async () => {
    renderForm();
    await pickType('Weight');
    const nav = screen.getByRole('navigation', { name: 'Steps' });
    await userEvent.type(screen.getByLabelText('Starting at'), '158');
    await userEvent.type(screen.getByLabelText('Target by Nov 30'), '150');
    expect(within(nav).getByRole('button', { name: /How much, by when/ })).toHaveTextContent(
      '158 to 150 lbsNov 1 to 30',
    );
    await userEvent.click(within(nav).getByRole('button', { name: /What/ }));
    expect(screen.getByRole('heading', { name: 'What are you working toward?' })).toBeInTheDocument();
  });

  it('adds a unit and sends it for approval, in one dialog', async () => {
    proposeUnit.mockResolvedValue({ unit: { id: 'new' }, status: 'pending' });
    renderForm();
    await pickType('Quran');
    await userEvent.type(screen.getByLabelText('Target for November'), '8');
    await userEvent.click(screen.getByRole('button', { name: '+ New unit' }));
    await userEvent.type(screen.getByLabelText('New unit name'), 'hizb');
    await userEvent.type(screen.getByLabelText('How many pages in 1 hizb'), '10');
    await userEvent.click(screen.getByRole('button', { name: 'Create and send for approval' }));

    await waitFor(() => expect(createGoal).toHaveBeenCalled());
    expect(proposeUnit).toHaveBeenCalledWith('c-quran', { name: 'hizb', to_base: 10 });
  });

  it('proposes a type in the right pane, then continues to its details', async () => {
    renderForm();
    await userEvent.click(await screen.findByRole('button', { name: /^Propose a type/ }));
    expect(screen.getByRole('heading', { name: 'Propose a type' })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Type name'), 'Swimming');
    await userEvent.type(screen.getByLabelText('Main unit'), 'laps');
    await userEvent.click(screen.getByRole('button', { name: 'Continue to goal details' }));

    expect(screen.getByLabelText('Target for November')).toBeInTheDocument();
    expect(screen.getByRole('note')).toHaveTextContent('Swimming is a new type');
    expect(
      screen.getByRole('button', { name: 'Create and send for approval' }),
    ).toBeInTheDocument();
  });

  it('scrolls the middle of the dialog so the footer stays reachable', async () => {
    renderForm();
    const body = await screen.findByTestId('new-goal-body');
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    expect(body).toHaveStyle({ overflowY: 'auto' });
    expect(body).toHaveStyle({ minHeight: '0' });
    // the footer is outside the scrolling region
    expect(body).not.toContainElement(screen.getByRole('button', { name: 'Cancel' }));
  });

  it('has no propose card when editing', async () => {
    renderForm({
      goal: {
        id: 'g1',
        user_id: 'u1',
        category_id: 'c-quran',
        period_key: '2026-11',
        start_date: '2026-11-01',
        end_date: '2026-11-30',
        schedule: null,
        season_id: null,
        title: 'x',
        target_value: 3,
        unit: 'pages',
        frequency_type: 'total',
        goal_type: 'accumulation',
        start_value: null,
        status: 'active',
        is_archived: false,
        created_at: '',
        updated_at: '',
      },
    });
    await screen.findByRole('heading', { name: "Here's your plan" });
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeInTheDocument();
    await userEvent.click(
      within(screen.getByTestId('new-goal-body')).getByRole('button', { name: /^What/ }),
    );
    expect(screen.queryByRole('button', { name: /Propose a type/ })).not.toBeInTheDocument();
  });
});

describe('A goal longer than a month', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2027, 0, 1, 12));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const january = { periodKey: '2027-01' };

  it('offers this month first, then end dates for several months', async () => {
    renderForm(january);
    await pickType('Quran');
    expect(screen.getByRole('radio', { name: /^This month\s*Jan 1 to 31/ })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await userEvent.click(screen.getByRole('radio', { name: /^Several months/ }));
    const ends = screen.getByRole('radiogroup', { name: 'Ends' });
    expect(within(ends).getAllByRole('radio').map((r) => r.textContent)).toEqual([
      'Feb 28',
      'Mar 31',
      'Jun 30',
      'Dec 31',
    ]);
  });

  it('offers all of next month too, saved like this one', async () => {
    renderForm(january);
    await pickType('Quran');
    await userEvent.click(screen.getByRole('radio', { name: /^February\s*Feb 1 to 28/ }));
    await userEvent.type(screen.getByLabelText('Target for February'), '200');
    await userEvent.click(screen.getByRole('button', { name: 'Create goal' }));
    await waitFor(() => expect(createGoal).toHaveBeenCalled());
    expect(createGoal.mock.calls[0][0]).toMatchObject({ period_key: '2027-02', target_value: 200 });
    expect(createGoal.mock.calls[0][0]).not.toHaveProperty('start_date');
  });

  it('offers no next month while another month is on screen', async () => {
    renderForm({ periodKey: '2026-12' });
    await pickType('Quran');
    expect(screen.getAllByRole('radio').map((r) => r.textContent)).toEqual(
      expect.arrayContaining(['DecemberDec 1 to 31', 'Several monthsUntil a month ends', 'My own datesAny start and end']),
    );
    expect(screen.queryByRole('radio', { name: /^January/ })).not.toBeInTheDocument();
  });

  it('is reviewed before it is created with its dates', async () => {
    renderForm(january);
    await pickType('Quran');
    await userEvent.click(screen.getByRole('radio', { name: /^Several months/ }));
    await userEvent.click(screen.getByRole('radio', { name: 'Mar 31' }));
    await userEvent.type(screen.getByLabelText('Target by Mar 31'), '600');
    expect(screen.queryByLabelText('Name your goal (optional)')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Next: your schedule' }));
    await userEvent.click(screen.getByRole('button', { name: 'Next: check your plan' }));

    expect(screen.getByRole('button', { name: /^When\s*Jan 1 to Mar 31\s*90 days/ })).toBeInTheDocument();
    const plan = screen.getByRole('region', { name: 'Where you should be' });
    expect(plan).toHaveTextContent('January 31207 pagesFebruary 28393 pagesMarch 31600 pages');
    await userEvent.type(screen.getByLabelText('Name your goal (optional)'), 'Khatm');
    await userEvent.click(screen.getByRole('button', { name: 'Create goal' }));

    await waitFor(() => expect(createGoal).toHaveBeenCalled());
    expect(createGoal).toHaveBeenCalledWith({
      user_id: 'u1',
      category_id: 'c-quran',
      start_date: '2027-01-01',
      end_date: '2027-03-31',
      title: 'Khatm',
      target_value: 600,
      unit: 'pages',
      frequency_type: 'total',
      goal_type: 'accumulation',
    });
  });

  it('takes my own dates, and refuses an end before the start', async () => {
    renderForm(january);
    await pickType('Quran');
    await userEvent.click(screen.getByRole('radio', { name: /^My own dates/ }));
    fireEvent.change(screen.getByLabelText('Starts'), { target: { value: '2027-02-10' } });
    fireEvent.change(screen.getByLabelText('Ends'), { target: { value: '2027-02-01' } });
    await userEvent.type(screen.getByLabelText('Target by Feb 1'), '50');
    await userEvent.click(screen.getByRole('button', { name: 'Next: your schedule' }));
    expect(screen.getByRole('alert')).toHaveTextContent('The end date is before the start date.');

    fireEvent.change(screen.getByLabelText('Ends'), { target: { value: '2027-02-20' } });
    await userEvent.click(screen.getByRole('button', { name: 'Next: your schedule' }));
    await userEvent.click(screen.getByRole('button', { name: 'Next: check your plan' }));
    await userEvent.click(screen.getByRole('button', { name: 'Create goal' }));
    await waitFor(() => expect(createGoal).toHaveBeenCalled());
    expect(createGoal.mock.calls[0][0]).toMatchObject({ start_date: '2027-02-10', end_date: '2027-02-20' });
  });

  it('compares the target with my recent pace, in the chosen unit', async () => {
    getRecentPace.mockResolvedValue({ days: 28, per_day: 9, unit: 'pages' });
    renderForm(january);
    await pickType('Quran');
    await userEvent.type(screen.getByLabelText('Target for January'), '200');
    expect(
      await screen.findByText("You've averaged 9 pages a day over the last 4 weeks. This needs 6.5."),
    ).toBeInTheDocument();
    expect(getRecentPace).toHaveBeenCalledWith('c-quran');

    await userEvent.click(screen.getByRole('radio', { name: 'juz' }));
    expect(
      screen.getByText("This needs 6.5 juz a day. You've averaged 0.5 over the last 4 weeks."),
    ).toBeInTheDocument();
  });

  it('gives the weekly rate of a reading goal instead', async () => {
    renderForm(january);
    await pickType('Weight');
    await userEvent.type(screen.getByLabelText('Starting at'), '158');
    await userEvent.type(screen.getByLabelText('Target by Jan 31'), '150');
    expect(screen.getByText('About 1.8 lbs a week.')).toBeInTheDocument();
    expect(getRecentPace).not.toHaveBeenCalled();
  });

  it('says when a goal of this type already runs in those dates', async () => {
    getGoals.mockImplementation((_user: string, period: string) =>
      Promise.resolve(
        period === '2027-02'
          ? [
              {
                id: 'other',
                category_id: 'c-quran',
                start_date: '2027-02-01',
                end_date: '2027-02-28',
                status: 'active',
                is_archived: false,
              },
            ]
          : [],
      ),
    );
    renderForm(january);
    await pickType('Quran');
    expect(screen.queryByText(/You already have/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: /^Several months/ }));
    expect(
      await screen.findByText(
        "You already have a Quran goal from Feb 1 to 28. A log counts toward one goal, so you'd pick which one each time.",
      ),
    ).toBeInTheDocument();
  });

  it('says that entries left outside shorter dates still count', async () => {
    getProgress.mockResolvedValue([{ logged_for: '2027-01-05' }, { logged_for: '2027-03-20' }]);
    renderForm({
      ...january,
      goal: {
        id: 'g1',
        user_id: 'u1',
        category_id: 'c-quran',
        period_key: '2027-01',
        start_date: '2027-01-01',
        end_date: '2027-03-31',
        schedule: null,
        season_id: null,
        title: '',
        target_value: 600,
        unit: 'pages',
        frequency_type: 'total',
        goal_type: 'accumulation',
        start_value: null,
        status: 'active',
        is_archived: false,
        created_at: '',
        updated_at: '',
      },
    });
    await userEvent.click(await screen.findByRole('button', { name: /^When/ }));
    expect(getProgress).not.toHaveBeenCalled();
    // Reads as it was picked: several months, with their ends
    expect(screen.getByRole('radio', { name: 'Mar 31' })).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(screen.getByRole('radio', { name: 'Feb 28' }));
    expect(
      await screen.findByText('1 entry falls outside these dates. It still counts toward this goal.'),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Next: your schedule' }));
    await userEvent.click(screen.getByRole('button', { name: 'Next: check your plan' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(updateGoal).toHaveBeenCalled());
    expect(updateGoal.mock.calls[0][1]).toMatchObject({ start_date: '2027-01-01', end_date: '2027-02-28' });
  });

  it('offers a coming goal end dates after its own start', async () => {
    renderForm({
      ...january,
      goal: {
        id: 'g1',
        user_id: 'u1',
        category_id: 'c-quran',
        period_key: '2027-08',
        start_date: '2027-08-01',
        end_date: '2027-08-31',
        schedule: null,
        season_id: null,
        title: '',
        target_value: 600,
        unit: 'pages',
        frequency_type: 'total',
        goal_type: 'accumulation',
        start_value: null,
        status: 'active',
        is_archived: false,
        created_at: '',
        updated_at: '',
      },
    });
    await userEvent.click(await screen.findByRole('button', { name: /^When/ }));
    await userEvent.click(screen.getByRole('radio', { name: /^Several months/ }));
    expect(screen.getByRole('radio', { name: 'Aug 1' })).toHaveAttribute('aria-checked', 'true');
    expect(within(screen.getByRole('radiogroup', { name: 'Ends' })).getAllByRole('radio')[0]).toHaveTextContent('Sep 30');
  });

  it('starts several months today or on the next 1st, and moves the ends along', async () => {
    vi.setSystemTime(new Date(2026, 11, 29, 12));
    renderForm({ periodKey: '2026-12' });
    await pickType('Quran');
    await userEvent.click(screen.getByRole('radio', { name: /^Several months/ }));
    expect(screen.getByRole('radio', { name: 'Jan 1' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: 'Feb 28' })).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(screen.getByRole('radio', { name: 'Today' }));
    expect(screen.getByRole('radio', { name: 'Feb 28' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: 'Jan 31' })).toBeInTheDocument();
  });

  it('moves focus to the heading of each new step', async () => {
    renderForm(january);
    await pickType('Quran');
    expect(screen.getByRole('heading', { name: 'How much, and by when?' })).toHaveFocus();
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('heading', { name: 'What are you working toward?' })).toHaveFocus();
  });
});

describe('A goal on a season', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2027, 0, 1, 12));
    getSeasons.mockResolvedValue([
      { id: 's-old', name: 'Ramadan 2026', start_date: '2026-02-18', end_date: '2026-03-19' },
      { id: 's-ram', name: 'Ramadan 2027', start_date: '2027-02-08', end_date: '2027-03-08' },
    ]);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const january = { periodKey: '2027-01' };
  const tile = () => screen.findByRole('radio', { name: /^Ramadan/ });

  it('offers coming seasons by name, and creates the goal on the one picked', async () => {
    renderForm(january);
    await pickType('Quran');
    expect(await tile()).toHaveTextContent('RamadanFeb 8 to Mar 8');
    expect(screen.queryByText(/Your admin set these dates/)).not.toBeInTheDocument();

    await userEvent.click(await tile());

    expect(
      screen.getByText('Your admin set these dates. If Ramadan moves by a day, this goal moves with it.'),
    ).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Target for Ramadan'), '600');
    await userEvent.click(screen.getByRole('button', { name: 'Next: your schedule' }));
    await userEvent.click(screen.getByRole('button', { name: 'Next: check your plan' }));
    expect(screen.getByRole('button', { name: /^When\s*Feb 8 to Mar 8\s*Ramadan · 29 days/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Create goal' }));

    await waitFor(() => expect(createGoal).toHaveBeenCalled());
    expect(createGoal).toHaveBeenCalledWith({
      user_id: 'u1',
      category_id: 'c-quran',
      season_id: 's-ram',
      title: '',
      target_value: 600,
      unit: 'pages',
      frequency_type: 'total',
      goal_type: 'accumulation',
    });
  });

  const onSeason: Goal = {
    id: 'g1',
    user_id: 'u1',
    category_id: 'c-quran',
    period_key: '2027-02',
    start_date: '2027-02-08',
    end_date: '2027-03-08',
    schedule: null,
    season_id: 's-ram',
    title: 'Khatm',
    target_value: 600,
    unit: 'pages',
    frequency_type: 'total',
    goal_type: 'accumulation',
    start_value: null,
    status: 'active',
    is_archived: false,
    created_at: '',
    updated_at: '',
  };

  it('keeps an edited goal on its season without sending dates', async () => {
    renderForm({ ...january, goal: onSeason });
    await userEvent.click(await screen.findByRole('button', { name: /^How much/ }));
    expect(await tile()).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Next: your schedule' }));
    await userEvent.click(screen.getByRole('button', { name: 'Next: check your plan' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(updateGoal).toHaveBeenCalled());
    const data = updateGoal.mock.calls[0][1];
    expect(data).not.toHaveProperty('start_date');
    expect(data).not.toHaveProperty('season_id');
  });

  it('takes it off the season when the dates are changed by hand', async () => {
    renderForm({ ...january, goal: onSeason });
    await userEvent.click(await screen.findByRole('button', { name: /^How much/ }));
    await userEvent.click(screen.getByRole('radio', { name: /^My own dates/ }));
    fireEvent.change(screen.getByLabelText('Ends'), { target: { value: '2027-03-09' } });
    await userEvent.click(screen.getByRole('button', { name: 'Next: your schedule' }));
    await userEvent.click(screen.getByRole('button', { name: 'Next: check your plan' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(updateGoal).toHaveBeenCalled());
    const data = updateGoal.mock.calls[0][1];
    expect(data).toMatchObject({ start_date: '2027-02-08', end_date: '2027-03-09' });
    expect(data).toMatchObject({ season_id: null });
  });
});

describe('The schedule step', () => {
  const january = { periodKey: '2027-01' };
  const button = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));
  const slide = (value: number) =>
    fireEvent.change(screen.getByRole('slider', { name: 'How early to do the work, from steady to aggressive' }), {
      target: { value: String(value) },
    });

  async function quranToMarch() {
    renderForm(january);
    await pickType('Quran');
    await userEvent.click(screen.getByRole('radio', { name: /^Several months/ }));
    await userEvent.click(screen.getByRole('radio', { name: 'Mar 31' }));
    await userEvent.type(screen.getByLabelText('Target by Mar 31'), '600');
    await button('Next: your schedule');
  }

  it('sits between the amount and the review, and sends what the slider says', async () => {
    getRecentPace.mockResolvedValue({ days: 28, per_day: 9, unit: 'pages' });
    await quranToMarch();
    expect(screen.getByRole('heading', { name: 'How do you want to get there?' })).toBeInTheDocument();
    expect(screen.getByText('600 pages, January 1 to March 31')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Step 3 of 4' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Steady' })).toBeInTheDocument();

    slide(0.5);
    expect(screen.getByRole('heading', { name: 'Front-loaded' })).toBeInTheDocument();
    expect(screen.getByRole('slider')).toHaveAttribute('aria-valuetext', 'Front-loaded');
    const months = screen.getByRole('list', { name: 'Planned for each month' });
    expect(months).toHaveTextContent('January274February187March139');
    expect(await screen.findByText("The first weeks ask for 10 pages a day. You've averaged 9.")).toBeInTheDocument();

    await button('Next: check your plan');
    expect(screen.getByRole('button', { name: /^Schedule\s*Front-loaded\s*10 pages a day at first/ })).toBeInTheDocument();
    await button('Create goal');
    await waitFor(() => expect(createGoal).toHaveBeenCalled());
    expect(createGoal.mock.calls[0][0].schedule).toEqual({
      front_load: 0.5,
      weekdays: null,
      month_amounts: null,
      days_off: [],
      phases: [],
    });
  });

  it('takes rest days, dates off and amounts per month, which must add up', async () => {
    await quranToMarch();
    await button(/^Advanced/);
    await button('Friday');
    expect(screen.getByRole('button', { name: 'Friday' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText("1 rest day a week. You won't be marked behind or reminded then.")).toBeInTheDocument();

    await button('+ Add dates off');
    fireEvent.change(screen.getByLabelText('First day off'), { target: { value: '2027-02-14' } });
    fireEvent.change(screen.getByLabelText('Last day off'), { target: { value: '2027-02-20' } });
    await button('Add');
    expect(screen.getByRole('button', { name: 'Remove Feb 14 to 20' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('switch', { name: 'Set each month myself' }));
    expect(screen.getByRole('heading', { name: 'Month by month' })).toBeInTheDocument();
    for (const [month, value] of [['January', '100'], ['February', '200'], ['March', '260']]) {
      await userEvent.clear(screen.getByLabelText(month));
      await userEvent.type(screen.getByLabelText(month), value);
    }
    expect(screen.getByText('40 pages left to place')).toBeInTheDocument();
    // What was typed, not stretched to fit
    expect(screen.getByRole('list', { name: 'Planned for each month' })).toHaveTextContent('January100February200March260');
    await button('Next: check your plan');
    expect(screen.getByRole('alert')).toHaveTextContent('The months add up to 560, not 600');

    await userEvent.clear(screen.getByLabelText('March'));
    await userEvent.type(screen.getByLabelText('March'), '300');
    expect(screen.getByText('Adds up to 600 of 600 pages')).toBeInTheDocument();
    await button('Next: check your plan');
    await button('Create goal');
    await waitFor(() => expect(createGoal).toHaveBeenCalled());
    expect(createGoal.mock.calls[0][0].schedule).toEqual({
      front_load: 0,
      weekdays: [0, 1, 2, 3, 4, 6],
      month_amounts: { '2027-01': 100, '2027-02': 200, '2027-03': 300 },
      days_off: [{ from: '2027-02-14', to: '2027-02-20' }],
      phases: [],
    });
  });

  it('keeps dates off that were filled in but not added, or says what is wrong with them', async () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    await quranToMarch();
    await button(/^Advanced/);
    await button('+ Add dates off');
    fireEvent.change(screen.getByLabelText('First day off'), { target: { value: '2027-04-02' } });
    await button('Next: check your plan');
    expect(screen.getByRole('alert')).toHaveTextContent("Dates off must be inside the goal's dates.");
    expect(scrolled).toHaveBeenCalledTimes(1);
    await button('Next: check your plan');
    expect(scrolled).toHaveBeenCalledTimes(2);

    fireEvent.change(screen.getByLabelText('First day off'), { target: { value: '2027-02-02' } });
    await button('Next: check your plan');
    await button('Create goal');
    await waitFor(() => expect(createGoal).toHaveBeenCalled());
    expect(createGoal.mock.calls[0][0].schedule.days_off).toEqual([{ from: '2027-02-02', to: '2027-02-02' }]);
  });

  it('shows the steady pace only beside a plan that is not steady', async () => {
    await quranToMarch();
    expect(screen.queryByText('Your plan')).not.toBeInTheDocument();
    slide(0.5);
    expect(screen.getByText('Your plan')).toBeInTheDocument();
  });

  it('offers a month goal a schedule first, and leaves it out otherwise', async () => {
    renderForm(january);
    await pickType('Quran');
    await userEvent.type(screen.getByLabelText('Target for January'), '200');
    expect(screen.getByRole('button', { name: 'Create goal' })).toBeInTheDocument();
    await button('Set a schedule first');
    expect(screen.getByRole('heading', { name: 'How do you want to get there?' })).toBeInTheDocument();
    await button(/^Advanced/);
    expect(screen.queryByRole('switch', { name: 'Set each month myself' })).not.toBeInTheDocument();
    await button('Back');
    await button('Create goal');
    await waitFor(() => expect(createGoal).toHaveBeenCalled());
    expect(createGoal.mock.calls[0][0]).not.toHaveProperty('schedule');
  });

  it('gives a daily goal only days and dates off', async () => {
    renderForm(january);
    await pickType('Quran');
    await userEvent.click(screen.getByRole('tab', { name: 'Daily' }));
    await userEvent.type(screen.getByLabelText('Target per day'), '5');
    await button('Set a schedule first');
    expect(screen.queryByRole('slider')).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Which days' })).toBeInTheDocument();
  });

  it('lets a reading goal change direction on the way', async () => {
    renderForm(january);
    await pickType('Weight');
    await userEvent.click(screen.getByRole('radio', { name: /^My own dates/ }));
    fireEvent.change(screen.getByLabelText('Ends'), { target: { value: '2027-07-31' } });
    await userEvent.type(screen.getByLabelText('Starting at'), '158');
    await userEvent.type(screen.getByLabelText('Target by Jul 31'), '160');
    await button('Next: your schedule');
    await button(/^Advanced/);
    expect(screen.queryByRole('group', { name: 'Which days' })).not.toBeInTheDocument();
    await button('+ Add a turning point');
    await button('Next: check your plan');
    expect(screen.getByRole('alert')).toHaveTextContent('Give each turning point a reading and a date');

    await userEvent.type(screen.getByLabelText('Turning point 1 in lbs'), '150');
    fireEvent.change(screen.getByLabelText('Turning point 1 date'), { target: { value: '2027-03-31' } });
    expect(screen.getByRole('heading', { name: 'Down to 150, then up to 160' })).toBeInTheDocument();
    expect(screen.getByText('Down 0.6 lbs a week')).toBeInTheDocument();
    await button('Next: check your plan');
    expect(screen.getByRole('button', { name: /^Schedule\s*Down to 150, then up to 160\s*Steady, turning on Mar 31/ })).toBeInTheDocument();
    await button('Create goal');
    await waitFor(() => expect(createGoal).toHaveBeenCalled());
    expect(createGoal.mock.calls[0][0].schedule.phases).toEqual([{ until: '2027-03-31', reading: 150 }]);
  });

  const stored = {
    id: 'g1',
    user_id: 'u1',
    category_id: 'c-quran',
    period_key: '2027-01',
    start_date: '2027-01-01',
    end_date: '2027-03-31',
    schedule: { front_load: 0.5, weekdays: [1, 2], month_amounts: null, days_off: [], phases: [] },
    title: 'Khatm',
    target_value: 600,
    unit: 'pages',
    frequency_type: 'total',
    goal_type: 'accumulation',
    start_value: null,
    status: 'active',
  } as unknown as Goal;

  it('opens on the stored schedule, and can clear it', async () => {
    renderForm({ goal: stored, startAtSchedule: true });
    expect(await screen.findByRole('heading', { name: 'How do you want to get there?' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Monday' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Friday' })).toHaveAttribute('aria-pressed', 'false');
    slide(0);
    for (const day of ['Sunday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']) await button(day);
    await button('Next: check your plan');
    await button('Save changes');
    await waitFor(() => expect(updateGoal).toHaveBeenCalled());
    expect(updateGoal.mock.calls[0][1].schedule).toBeNull();
  });
});

describe('Big goals in the workshop', () => {
  it('offers "A big goal" above the types only when it can open one', async () => {
    const onBigGoal = vi.fn();
    renderForm({ onBigGoal });
    await userEvent.click(await screen.findByRole('button', { name: /^A big goal/ }));
    expect(onBigGoal).toHaveBeenCalled();
    expect(screen.getByText('Pick something to log, or start from a bigger goal.')).toBeInTheDocument();
  });

  it('has no big goal entry otherwise', async () => {
    renderForm();
    await screen.findByRole('button', { name: /^Quran/ });
    expect(screen.queryByRole('button', { name: /^A big goal/ })).not.toBeInTheDocument();
  });

  it("runs a smaller goal to the big goal's date and sends which big goal it is", async () => {
    renderForm({ prefill: { bigGoalId: 'b1', end: '2099-05-31' } });
    await pickType('Quran');
    expect(screen.getByRole('radio', { name: /^My own dates/ })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByLabelText('Ends')).toHaveValue('2099-05-31');
    await userEvent.click(screen.getByRole('radio', { name: /^November/ }));
    await userEvent.type(screen.getByLabelText('Target for November'), '30');
    await userEvent.click(screen.getByRole('button', { name: 'Create goal' }));
    await waitFor(() => expect(createGoal).toHaveBeenCalled());
    expect(createGoal.mock.calls[0][0]).toMatchObject({ big_goal_id: 'b1', period_key: '2026-11' });
  });

  it('hands the goal back instead of saving it when collecting', async () => {
    const collect = vi.fn();
    const { onClose } = renderForm({ collect });
    await pickType('Quran');
    await userEvent.type(screen.getByLabelText('Target for November'), '30');
    await userEvent.click(screen.getByRole('button', { name: 'Add goal' }));
    expect(collect).toHaveBeenCalledWith(expect.objectContaining({ category_id: 'c-quran', target_value: 30 }), 'Quran', 'book', false);
    expect(createGoal).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });
});
