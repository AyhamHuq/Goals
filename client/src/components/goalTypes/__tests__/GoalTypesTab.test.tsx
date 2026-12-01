import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import type { Category, GoalTypeRequests } from '../../../types';

const h = vi.hoisted(() => ({ desktop: true }));
const getGoalTypeRequests = vi.fn();
const getCategories = vi.fn();
const approveGoalType = vi.fn();
const rejectGoalType = vi.fn();
const approveUnit = vi.fn();
const rejectUnit = vi.fn();
const updateGoalType = vi.fn();
const showToast = vi.fn();

vi.mock('../../shell/shell', () => ({ useIsDesktop: () => h.desktop, useShell: () => ({}) }));
vi.mock('../../../context/UserContext', () => ({
  useUserContext: () => ({
    selectedUser: { id: 'u1', group_id: 'g1', role: 'admin', display_name: 'Omar' },
  }),
}));
vi.mock('../../Toast', () => ({ useToast: () => ({ showToast }) }));
vi.mock('../../../api/categories', () => ({
  getGoalTypeRequests: () => getGoalTypeRequests(),
  getCategories: () => getCategories(),
  approveGoalType: (...a: unknown[]) => approveGoalType(...a),
  rejectGoalType: (...a: unknown[]) => rejectGoalType(...a),
  approveUnit: (...a: unknown[]) => approveUnit(...a),
  rejectUnit: (...a: unknown[]) => rejectUnit(...a),
  updateGoalType: (...a: unknown[]) => updateGoalType(...a),
}));

import GoalTypesTab from '../GoalTypesTab';

const unit = (id: string, name: string, to_base: number | null, is_main = false) => ({
  id,
  name,
  to_base,
  is_main,
  sort_order: 0,
});
const sara = { id: 'u2', display_name: 'Sara' };
const recently = new Date(Date.now() - 2 * 3600 * 1000).toISOString();
const earlier = new Date(Date.now() - 5 * 3600 * 1000).toISOString();

const requests: GoalTypeRequests = {
  types: [
    {
      id: 't1',
      name: 'Swimming',
      icon: 'wave',
      goal_type: 'accumulation',
      units: [unit('s1', 'laps', 1, true), unit('s2', 'meters', 0.04)],
      proposed_by: sara,
      created_at: recently,
      waiting_goals: [
        { id: 'g1', title: 'Swim 40 laps', unit: 'laps', target_value: 40, owner: sara },
      ],
      similar: [{ id: 'c-fit', name: 'Fitness', units: ['minutes', 'hours'] }],
    },
  ],
  units: [
    {
      id: 'x1',
      name: 'hizb',
      to_base: 10,
      category: {
        id: 'c-quran',
        name: 'Quran',
        icon: 'book',
        units: [unit('q1', 'pages', 1, true), unit('q2', 'juz', 20)],
      },
      proposed_by: { id: 'u3', display_name: 'Adam' },
      created_at: earlier,
      waiting_goals: [
        {
          id: 'g2',
          title: 'Finish Al-Baqarah',
          unit: 'hizb',
          target_value: 8,
          owner: { id: 'u3', display_name: 'Adam' },
        },
      ],
    },
  ],
};

const quran: Category = {
  id: 'c-quran',
  name: 'Quran',
  icon: 'book',
  sort_order: 0,
  goal_type: 'accumulation',
  units: [unit('q1', 'pages', 1, true), unit('q2', 'juz', 20)],
  goals_this_month: 6,
};
const weight: Category = {
  id: 'c-weight',
  name: 'Weight',
  icon: 'scale',
  sort_order: 1,
  goal_type: 'measurement',
  units: [unit('w1', 'lbs', 1, true)],
  goals_this_month: 2,
};

function renderTab() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <GoalTypesTab />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  [
    getGoalTypeRequests,
    getCategories,
    approveGoalType,
    rejectGoalType,
    approveUnit,
    rejectUnit,
    updateGoalType,
    showToast,
  ].forEach((m) => m.mockReset());
  h.desktop = true;
  getGoalTypeRequests.mockResolvedValue(requests);
  getCategories.mockResolvedValue([quran, weight]);
  approveGoalType.mockResolvedValue({});
  rejectGoalType.mockResolvedValue(undefined);
  approveUnit.mockResolvedValue({});
  rejectUnit.mockResolvedValue(undefined);
  updateGoalType.mockResolvedValue({});
});

describe('GoalTypesTab on desktop', () => {
  it('lists the waiting requests oldest first and reviews the first one', async () => {
    renderTab();
    const nav = await screen.findByRole('navigation', { name: 'Waiting for review' });
    const buttons = await within(nav).findAllByRole('button');
    expect(buttons[0]).toHaveTextContent('New unit on Quran');
    expect(buttons[0]).toHaveTextContent('hizb · 1 hizb = 10 pages');
    expect(buttons[0]).toHaveTextContent('Adam · for “Finish Al-Baqarah” · 5h ago');
    expect(buttons[1]).toHaveTextContent('New type');
    expect(buttons[1]).toHaveTextContent('Sara · for “Swim 40 laps” · 2h ago');
    expect(buttons[0]).toHaveAttribute('aria-current', 'true');
    expect(screen.getByRole('region', { name: 'Review hizb' })).toBeInTheDocument();
  });

  it('shows the type under review: name, icon, tracking, units, similar types and the note box', async () => {
    renderTab();
    await userEvent.click(await screen.findByRole('button', { name: /Swimming/ }));
    const panel = screen.getByRole('region', { name: 'Review Swimming' });
    expect(within(panel).getByLabelText('Name')).toHaveValue('Swimming');
    expect(
      within(panel).getByRole('tab', { name: 'Running total', selected: true }),
    ).toBeInTheDocument();
    expect(within(panel).getByLabelText('How many meters in 1 laps')).toHaveValue('25');
    expect(within(panel).getByRole('note')).toHaveTextContent(
      'Similar type: Fitness (minutes, hours).',
    );
    expect(within(panel).getByLabelText('Note to Sara (optional)')).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Approve' })).toBeInTheDocument();
  });

  it('leaves out the similar-type box when nothing is similar', async () => {
    renderTab();
    await screen.findByRole('region', { name: 'Review hizb' });
    expect(screen.queryByText(/Similar type/)).not.toBeInTheDocument();
  });

  it('approves a type as proposed, sending no edits', async () => {
    renderTab();
    await userEvent.click(await screen.findByRole('button', { name: /Swimming/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(approveGoalType).toHaveBeenCalledWith('t1', {}));
    expect(showToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Swimming approved' }),
    );
  });

  it('approves with changes: a new rate shows "was 25", and only what changed is sent', async () => {
    renderTab();
    await userEvent.click(await screen.findByRole('button', { name: /Swimming/ }));
    const rate = screen.getByLabelText('How many meters in 1 laps');
    await userEvent.clear(rate);
    await userEvent.type(rate, '50');
    expect(screen.getByText('was 25')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Approve with changes' }));
    await waitFor(() =>
      expect(approveGoalType).toHaveBeenCalledWith('t1', { units: [{ id: 's2', to_base: 0.02 }] }),
    );
  });

  it('approves with a fixed name, icon, kind and an added unit', async () => {
    renderTab();
    await userEvent.click(await screen.findByRole('button', { name: /Swimming/ }));
    const name = screen.getByLabelText('Name');
    await userEvent.clear(name);
    await userEvent.type(name, 'Pool swimming');
    await userEvent.click(screen.getByRole('tab', { name: 'Latest reading' }));
    await userEvent.click(screen.getByRole('button', { name: '+ Add unit' }));
    await userEvent.type(screen.getByLabelText('Unit name'), 'km');
    await userEvent.type(screen.getByLabelText('How many km in 1 laps'), '0.025');
    await userEvent.click(screen.getByRole('button', { name: 'Approve with changes' }));
    await waitFor(() => expect(approveGoalType).toHaveBeenCalled());
    expect(approveGoalType).toHaveBeenCalledWith('t1', {
      name: 'Pool swimming',
      goal_type: 'measurement',
      add_units: [{ name: 'km', to_base: 40 }],
    });
  });

  it('will not approve a type whose new unit has no rate', async () => {
    renderTab();
    await userEvent.click(await screen.findByRole('button', { name: /Swimming/ }));
    await userEvent.click(screen.getByRole('button', { name: '+ Add unit' }));
    await userEvent.type(screen.getByLabelText('Unit name'), 'km');
    await userEvent.click(screen.getByRole('button', { name: 'Approve with changes' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Say how km compares to laps.');
    expect(approveGoalType).not.toHaveBeenCalled();
  });

  it('does not approve a type: sends the note', async () => {
    renderTab();
    await userEvent.click(await screen.findByRole('button', { name: /Swimming/ }));
    await userEvent.type(screen.getByLabelText('Note to Sara (optional)'), 'Use Fitness for now');
    await userEvent.click(screen.getByRole('button', { name: "Don't approve" }));
    await waitFor(() => expect(rejectGoalType).toHaveBeenCalledWith('t1', 'Use Fitness for now'));
  });

  it('does not approve without a note: sends none', async () => {
    renderTab();
    await userEvent.click(await screen.findByRole('button', { name: /Swimming/ }));
    await userEvent.click(screen.getByRole('button', { name: "Don't approve" }));
    await waitFor(() => expect(rejectGoalType).toHaveBeenCalledWith('t1', undefined));
  });

  it("reviews a unit request: the proposed rate against the main unit, and the type's other units", async () => {
    renderTab();
    const panel = await screen.findByRole('region', { name: 'Review hizb' });
    expect(within(panel).getByLabelText('How many pages in 1 hizb')).toHaveValue('10');
    expect(within(panel).getByText(/pages, juz/)).toBeInTheDocument();
    expect(within(panel).queryByText(/Similar type/)).not.toBeInTheDocument();
  });

  it('approves a unit as proposed, with no rate change', async () => {
    renderTab();
    await screen.findByRole('region', { name: 'Review hizb' });
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(approveUnit).toHaveBeenCalledWith('x1', undefined));
  });

  it('approves a unit with a corrected rate', async () => {
    renderTab();
    await screen.findByRole('region', { name: 'Review hizb' });
    // 1 hizb = 10 pages reads "1 hizb = [10] pages" (the unit is bigger than the main unit)
    const rate = screen.getByLabelText('How many pages in 1 hizb');
    await userEvent.clear(rate);
    await userEvent.type(rate, '8');
    await userEvent.click(screen.getByRole('button', { name: 'Approve with changes' }));
    await waitFor(() => expect(approveUnit).toHaveBeenCalledWith('x1', 8));
  });

  it('does not approve a unit', async () => {
    renderTab();
    await screen.findByRole('region', { name: 'Review hizb' });
    await userEvent.type(screen.getByLabelText('Note to Adam (optional)'), 'Track pages');
    await userEvent.click(screen.getByRole('button', { name: "Don't approve" }));
    await waitFor(() => expect(rejectUnit).toHaveBeenCalledWith('x1', 'Track pages'));
  });

  it('shows the server message when approving fails', async () => {
    approveGoalType.mockRejectedValue(
      Object.assign(new Error('409'), {
        isAxiosError: true,
        response: { status: 409, data: { error: 'A goal type with that name already exists' } },
      }),
    );
    renderTab();
    await userEvent.click(await screen.findByRole('button', { name: /Swimming/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'A goal type with that name already exists',
    );
  });

  it('says so when nothing is waiting, and still shows the approved types', async () => {
    getGoalTypeRequests.mockResolvedValue({ types: [], units: [] });
    renderTab();
    expect(await screen.findByText('No goal types are waiting for review.')).toBeInTheDocument();
    expect(await screen.findByRole('region', { name: 'Approved types' })).toBeInTheDocument();
  });
});

describe('Approved types', () => {
  async function table() {
    return within(await screen.findByRole('region', { name: 'Approved types' }));
  }

  it('lists each type with how it is tracked, its units with rates, and goals this month', async () => {
    renderTab();
    const t = await table();
    expect(await t.findByText('Approved types · 2')).toBeInTheDocument();
    const quranRow = t.getByText('Quran').closest('tr') as HTMLElement;
    expect(within(quranRow).getByText('Running total')).toBeInTheDocument();
    expect(within(quranRow).getByText('pages, juz · 1 juz = 20 pages')).toBeInTheDocument();
    expect(within(quranRow).getByText('6')).toBeInTheDocument();
    const weightRow = t.getByText('Weight').closest('tr') as HTMLElement;
    expect(within(weightRow).getByText('Latest reading')).toBeInTheDocument();
    expect(within(weightRow).getByText('lbs')).toBeInTheDocument();
  });

  it('edits a type in a sheet: the admin re-adds a rate and saves only that change', async () => {
    renderTab();
    const t = await table();
    await userEvent.click(await t.findByRole('button', { name: 'Edit Quran' }));
    const sheet = await screen.findByRole('dialog', { name: 'Edit Quran' });
    const rate = within(sheet).getByLabelText('How many pages in 1 juz');
    expect(rate).toHaveValue('20');
    await userEvent.clear(rate);
    await userEvent.type(rate, '15');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save changes' }));
    await waitFor(() =>
      expect(updateGoalType).toHaveBeenCalledWith('c-quran', {
        units: [{ id: 'q2', to_base: 15 }],
      }),
    );
    expect(showToast).toHaveBeenCalledWith(expect.objectContaining({ message: 'Quran updated' }));
  });

  it('cannot change the tracking kind of an approved type', async () => {
    renderTab();
    const t = await table();
    await userEvent.click(await t.findByRole('button', { name: 'Edit Quran' }));
    const sheet = await screen.findByRole('dialog', { name: 'Edit Quran' });
    expect(within(sheet).queryByRole('tab', { name: 'Latest reading' })).not.toBeInTheDocument();
  });

  it('closes without saving when nothing changed', async () => {
    renderTab();
    const t = await table();
    await userEvent.click(await t.findByRole('button', { name: 'Edit Quran' }));
    const sheet = await screen.findByRole('dialog', { name: 'Edit Quran' });
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save changes' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Edit Quran' })).not.toBeInTheDocument(),
    );
    expect(updateGoalType).not.toHaveBeenCalled();
  });
});

describe('GoalTypesTab on a phone', () => {
  beforeEach(() => {
    h.desktop = false;
  });

  it('lists the waiting requests as links to their review page', async () => {
    renderTab();
    const links = await screen.findAllByRole('link');
    expect(links[0]).toHaveAttribute('href', '/members/types/unit/x1');
    expect(links[1]).toHaveAttribute('href', '/members/types/type/t1');
    expect(links[1]).toHaveTextContent('Sara · for “Swim 40 laps” · 2h ago');
  });

  it('lists the approved types with an Edit button each', async () => {
    renderTab();
    const section = within(await screen.findByRole('region', { name: 'Approved types' }));
    expect(await section.findByText('Approved types · 2')).toBeInTheDocument();
    expect(section.getByText('6 goals this month')).toBeInTheDocument();
    expect(section.getByRole('button', { name: 'Edit Weight' })).toBeInTheDocument();
  });
});
