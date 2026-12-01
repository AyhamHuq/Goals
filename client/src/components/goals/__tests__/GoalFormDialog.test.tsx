import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import type { Category, Goal } from '../../../types';

const h = vi.hoisted(() => ({ desktop: false }));
const selectedUser = vi.fn();
const getCategories = vi.fn();
const proposeGoalType = vi.fn();
const proposeUnit = vi.fn();
const createGoal = vi.fn();
const updateGoal = vi.fn();
const showToast = vi.fn();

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
}));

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
  ].forEach((m) => m.mockReset());
  h.desktop = false;
  selectedUser.mockReturnValue(MEMBER);
  getCategories.mockResolvedValue([quran, weight, reading]);
  createGoal.mockResolvedValue({ id: 'g-new' });
  updateGoal.mockResolvedValue({ id: 'g1' });
});

describe('New goal on a phone: an approved type and unit', () => {
  it('lists the group types with their units, then a dashed propose card', async () => {
    renderForm();
    expect(await screen.findByRole('heading', { name: 'What kind of goal?' })).toBeInTheDocument();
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

    expect(screen.getByText('Goal details')).toBeInTheDocument();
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

  it('goes back to the type list with Change', async () => {
    renderForm();
    await pickType('Quran');
    await userEvent.click(screen.getByRole('button', { name: 'Change' }));
    expect(screen.getByRole('heading', { name: 'What kind of goal?' })).toBeInTheDocument();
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
    expect(screen.queryByText('Goal details')).not.toBeInTheDocument();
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

  it('opens on the details with the goal filled in, and offers no new units', async () => {
    renderForm({ goal });
    expect(await screen.findByDisplayValue('Read 300 pages')).toBeInTheDocument();
    expect(screen.getByLabelText('Target for November')).toHaveValue('300');
    expect(screen.getByRole('radio', { name: 'pages' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.queryByRole('button', { name: '+ New unit' })).not.toBeInTheDocument();
  });

  it('saves the change with an update, not a create', async () => {
    renderForm({ goal });
    const target = await screen.findByLabelText('Target for November');
    await userEvent.clear(target);
    await userEvent.type(target, '15');
    await userEvent.click(screen.getByRole('radio', { name: 'juz' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(updateGoal).toHaveBeenCalled());
    expect(updateGoal).toHaveBeenCalledWith(
      'g1',
      expect.objectContaining({ category_id: 'c-quran', unit: 'juz', target_value: 15 }),
    );
    expect(createGoal).not.toHaveBeenCalled();
  });

  it('lists approved types only, with no propose card', async () => {
    renderForm({ goal });
    await screen.findByLabelText('Target for November');
    await userEvent.click(screen.getByRole('button', { name: 'Change' }));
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
    expect(await screen.findByRole('heading', { name: 'What kind of goal?' })).toBeInTheDocument();
  });
});

describe('New goal on desktop', () => {
  beforeEach(() => {
    h.desktop = true;
  });

  it('shows the group types beside the form, with the first one chosen', async () => {
    renderForm();
    const nav = await screen.findByRole('navigation', { name: 'Goal type' });
    await within(nav).findByRole('button', { name: /^Quran/ });
    expect(within(nav).getByText("Your group's types")).toBeInTheDocument();
    expect(within(nav).getByRole('button', { name: /^Quran/ })).toHaveAttribute(
      'aria-current',
      'true',
    );
    expect(screen.getByLabelText('Target for November')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create goal' })).toBeInTheDocument();
  });

  it('switches type from the list', async () => {
    renderForm();
    const nav = await screen.findByRole('navigation', { name: 'Goal type' });
    await within(nav).findByRole('button', { name: /^Quran/ });
    await userEvent.click(within(nav).getByRole('button', { name: /^Weight/ }));
    expect(screen.getByLabelText('Starting at')).toBeInTheDocument();
    expect(within(nav).getByRole('button', { name: /^Weight/ })).toHaveAttribute(
      'aria-current',
      'true',
    );
  });

  it('adds a unit and sends it for approval, in one dialog', async () => {
    proposeUnit.mockResolvedValue({ unit: { id: 'new' }, status: 'pending' });
    renderForm();
    await userEvent.type(await screen.findByLabelText('Target for November'), '8');
    await userEvent.click(screen.getByRole('button', { name: '+ New unit' }));
    await userEvent.type(screen.getByLabelText('New unit name'), 'hizb');
    await userEvent.type(screen.getByLabelText('How many pages in 1 hizb'), '10');
    await userEvent.click(screen.getByRole('button', { name: 'Create and send for approval' }));

    await waitFor(() => expect(createGoal).toHaveBeenCalled());
    expect(proposeUnit).toHaveBeenCalledWith('c-quran', { name: 'hizb', to_base: 10 });
  });

  it('proposes a type in the right pane, then continues to its details', async () => {
    renderForm();
    await userEvent.click(await screen.findByRole('button', { name: '+ Propose a new type' }));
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
    expect(body).toHaveStyle({ overflowY: 'auto' });
    expect(body).toHaveStyle({ minHeight: '0' });
    // the footer is outside the scrolling region
    expect(body).not.toContainElement(screen.getByRole('button', { name: 'Cancel' }));
  });

  it('has no propose button when editing', async () => {
    renderForm({
      goal: {
        id: 'g1',
        user_id: 'u1',
        category_id: 'c-quran',
        period_key: '2026-11',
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
    await screen.findByLabelText('Target for November');
    expect(screen.queryByRole('button', { name: '+ Propose a new type' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeInTheDocument();
  });
});
