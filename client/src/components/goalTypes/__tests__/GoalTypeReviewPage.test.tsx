import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import type { GoalTypeRequests } from '../../../types';

const h = vi.hoisted(() => ({ desktop: false, role: 'admin' }));
const getGoalTypeRequests = vi.fn();
const approveGoalType = vi.fn();
const rejectGoalType = vi.fn();
const approveUnit = vi.fn();
const showToast = vi.fn();

vi.mock('../../shell/shell', () => ({ useIsDesktop: () => h.desktop, useShell: () => ({}) }));
vi.mock('../../../context/UserContext', () => ({
  useUserContext: () => ({ selectedUser: { id: 'u1', group_id: 'g1', role: h.role } }),
}));
vi.mock('../../Toast', () => ({ useToast: () => ({ showToast }) }));
vi.mock('../../../api/categories', () => ({
  getGoalTypeRequests: () => getGoalTypeRequests(),
  approveGoalType: (...a: unknown[]) => approveGoalType(...a),
  rejectGoalType: (...a: unknown[]) => rejectGoalType(...a),
  approveUnit: (...a: unknown[]) => approveUnit(...a),
  rejectUnit: vi.fn(),
}));

import GoalTypeReviewPage from '../GoalTypeReviewPage';

const unit = (id: string, name: string, to_base: number | null, is_main = false) => ({
  id,
  name,
  to_base,
  is_main,
  sort_order: 0,
});
const sara = { id: 'u2', display_name: 'Sara' };
const swimming = {
  id: 't1',
  name: 'Swimming',
  icon: 'wave',
  goal_type: 'accumulation' as const,
  units: [unit('s1', 'laps', 1, true), unit('s2', 'meters', 0.04)],
  proposed_by: sara,
  created_at: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
  waiting_goals: [{ id: 'g1', title: 'Swim 40 laps', unit: 'laps', target_value: 40, owner: sara }],
  similar: [{ id: 'c-fit', name: 'Fitness', units: ['minutes', 'hours'] }],
};
const hizb = {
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
  created_at: new Date(Date.now() - 5 * 3600 * 1000).toISOString(),
  waiting_goals: [],
};
const both: GoalTypeRequests = { types: [swimming], units: [hizb] };

function renderPage(path: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/members/types/:kind/:id" element={<GoalTypeReviewPage />} />
          <Route path="/members" element={<div>members page</div>} />
          <Route path="/members/:section" element={<div>members page</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  [getGoalTypeRequests, approveGoalType, rejectGoalType, approveUnit, showToast].forEach((m) =>
    m.mockReset(),
  );
  h.desktop = false;
  h.role = 'admin';
  getGoalTypeRequests.mockResolvedValue(both);
  approveGoalType.mockResolvedValue({});
  rejectGoalType.mockResolvedValue(undefined);
  approveUnit.mockResolvedValue({});
});

describe('GoalTypeReviewPage', () => {
  it('shows where you are in the queue, the proposer and the type under review', async () => {
    renderPage('/members/types/type/t1');
    // oldest first: the hizb request is 1 of 2
    expect(await screen.findByText('Goal type requests · 2 of 2')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 1, name: 'New type: Swimming' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Sara')).toBeInTheDocument();
    expect(screen.getByText(/proposed this for “Swim 40 laps” · 2h ago/)).toBeInTheDocument();
    expect(screen.getByLabelText('Name')).toHaveValue('Swimming');
    expect(screen.getByLabelText('How many meters in 1 laps')).toHaveValue('25');
    expect(screen.getByRole('button', { name: 'Back to group' })).toBeInTheDocument();
  });

  it('shows the similar-type box only when there is one', async () => {
    renderPage('/members/types/type/t1');
    expect(await screen.findByRole('note')).toHaveTextContent(
      'Similar type: Fitness (minutes, hours).',
    );
  });

  it('has no similar-type box for a unit', async () => {
    renderPage('/members/types/unit/x1');
    await screen.findByRole('heading', { level: 1, name: 'New unit: hizb on Quran' });
    expect(screen.queryByText(/Similar type/)).not.toBeInTheDocument();
  });

  it('shows the next request as a card that links to it', async () => {
    renderPage('/members/types/type/t1');
    const card = (await screen.findByText('Next request')).closest('a') as HTMLElement;
    expect(card).toHaveAttribute('href', '/members/types/unit/x1');
    expect(card).toHaveTextContent('Adam · new unit “hizb” on Quran');
    expect(card).toHaveTextContent('1 hizb = 10 pages');
  });

  it('has no next card when it is the only request', async () => {
    getGoalTypeRequests.mockResolvedValue({ types: [swimming], units: [] });
    renderPage('/members/types/type/t1');
    await screen.findByText('Goal type requests · 1 of 1');
    expect(screen.queryByText('Next request')).not.toBeInTheDocument();
  });

  it('approves and moves on to the next request', async () => {
    renderPage('/members/types/type/t1');
    await userEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(approveGoalType).toHaveBeenCalledWith('t1', {}));
    // there was a request after Swimming in the list (none after it: goes to the earlier one)
    expect(
      await screen.findByRole('heading', { level: 1, name: 'New unit: hizb on Quran' }),
    ).toBeInTheDocument();
  });

  it('goes back to the group when the last request is decided', async () => {
    getGoalTypeRequests.mockResolvedValue({ types: [swimming], units: [] });
    renderPage('/members/types/type/t1');
    await userEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    expect(await screen.findByText('members page')).toBeInTheDocument();
  });

  it('turns Approve into "Approve with changes" once something is edited', async () => {
    renderPage('/members/types/type/t1');
    await screen.findByRole('button', { name: 'Approve' });
    const rate = screen.getByLabelText('How many meters in 1 laps');
    await userEvent.clear(rate);
    await userEvent.type(rate, '50');
    expect(screen.getByText('was 25')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Approve with changes' }));
    await waitFor(() =>
      expect(approveGoalType).toHaveBeenCalledWith('t1', { units: [{ id: 's2', to_base: 0.02 }] }),
    );
  });

  it('does not approve, with the note', async () => {
    renderPage('/members/types/type/t1');
    await userEvent.type(await screen.findByLabelText('Note to Sara (optional)'), 'Use Fitness');
    await userEvent.click(screen.getByRole('button', { name: "Don't approve" }));
    await waitFor(() => expect(rejectGoalType).toHaveBeenCalledWith('t1', 'Use Fitness'));
  });

  it('stays put and shows the problem when approving fails', async () => {
    approveGoalType.mockRejectedValue(
      Object.assign(new Error('409'), {
        isAxiosError: true,
        response: { status: 409, data: { error: 'This request was already decided' } },
      }),
    );
    renderPage('/members/types/type/t1');
    await userEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This request was already decided');
    expect(screen.queryByText('members page')).not.toBeInTheDocument();
  });

  it('goes back to the goal types tab when the request is gone', async () => {
    renderPage('/members/types/type/gone');
    expect(await screen.findByText('members page')).toBeInTheDocument();
  });

  it('is for phones and admins only', async () => {
    h.desktop = true;
    renderPage('/members/types/type/t1');
    expect(await screen.findByText('members page')).toBeInTheDocument();
  });

  it('sends a member away', async () => {
    h.role = 'member';
    renderPage('/members/types/type/t1');
    expect(await screen.findByText('members page')).toBeInTheDocument();
    expect(getGoalTypeRequests).not.toHaveBeenCalled();
  });
});
