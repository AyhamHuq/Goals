import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import type { SeasonSummary } from '../../../../types';

const api = { getSeasons: vi.fn(), createSeason: vi.fn(), updateSeason: vi.fn(), deleteSeason: vi.fn() };
vi.mock('../../../../api/seasons', () => ({
  getSeasons: () => api.getSeasons(),
  createSeason: (...a: unknown[]) => api.createSeason(...a),
  updateSeason: (...a: unknown[]) => api.updateSeason(...a),
  deleteSeason: (...a: unknown[]) => api.deleteSeason(...a),
}));
const showToast = vi.fn();
vi.mock('../../../Toast', () => ({ useToast: () => ({ showToast }) }));
vi.mock('../../../shell/shell', () => ({ useIsDesktop: () => false, useShell: () => ({}) }));
vi.mock('../../../../utils/goalMonth', () => ({ localToday: () => '2026-12-29' }));

import SeasonsSection from '../SeasonsSection';

const ramadan: SeasonSummary = {
  id: 's1',
  name: 'Ramadan 2027',
  start_date: '2027-02-08',
  end_date: '2027-03-08',
  goal_count: 4,
  people: [{ id: 'u1', display_name: 'Abbu', avatar_color: '#1976d2' }],
};

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <SeasonsSection />
    </QueryClientProvider>,
  );
}

const card = () => screen.findByRole('region', { name: 'Ramadan 2027' });
const addCard = () => screen.getByRole('region', { name: 'Add a season' });

beforeEach(() => {
  vi.clearAllMocks();
  api.getSeasons.mockResolvedValue([ramadan]);
});

describe('a season', () => {
  it('shows its dates, length, state and who uses it', async () => {
    show();
    const region = await card();
    expect(region).toHaveTextContent('Feb 8 to Mar 8 · 29 days');
    expect(region).toHaveTextContent('Coming up');
    expect(region).toHaveTextContent('4 goals use this season');
    expect(within(region).getByLabelText('First day')).toHaveValue('2027-02-08');
    expect(within(region).getByRole('button', { name: 'Save' })).toBeInTheDocument();
  });

  it('says it moves the goals when the dates change, and what happened', async () => {
    api.updateSeason.mockResolvedValue({ season: ramadan, moved: 4 });
    show();
    const region = await card();
    fireEvent.change(within(region).getByLabelText('First day'), { target: { value: '2027-02-09' } });
    fireEvent.change(within(region).getByLabelText('Last day'), { target: { value: '2027-03-09' } });

    await userEvent.click(within(region).getByRole('button', { name: 'Save and move 4 goals' }));

    expect(api.updateSeason).toHaveBeenCalledWith('s1', {
      name: 'Ramadan 2027',
      start_date: '2027-02-09',
      end_date: '2027-03-09',
    });
    await waitFor(() => expect(showToast).toHaveBeenCalledWith({ message: 'Ramadan 2027 saved. 4 goals moved.' }));
  });

  it('refuses a last day before the first', async () => {
    show();
    const region = await card();
    fireEvent.change(within(region).getByLabelText('Last day'), { target: { value: '2027-02-01' } });
    await userEvent.click(within(region).getByRole('button', { name: /^Save/ }));
    expect(within(region).getByRole('alert')).toHaveTextContent('The last day is before the first day.');
    expect(api.updateSeason).not.toHaveBeenCalled();
  });

  it('asks before removing, saying goals keep their dates', async () => {
    api.deleteSeason.mockResolvedValue(undefined);
    show();
    await userEvent.click(within(await card()).getByRole('button', { name: 'Remove' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('4 goals keep their dates.');
    expect(api.deleteSeason).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(api.deleteSeason).toHaveBeenCalledWith('s1'));
  });

  it('puts ended seasons after the add form', async () => {
    api.getSeasons.mockResolvedValue([
      { ...ramadan, id: 's0', name: 'Summer 2026', start_date: '2026-06-01', end_date: '2026-08-31' },
      ramadan,
    ]);
    show();
    await card();
    expect(screen.getAllByRole('region').map((r) => r.getAttribute('aria-label'))).toEqual([
      'Ramadan 2027',
      'Add a season',
      'Summer 2026',
    ]);
    expect(screen.getByRole('region', { name: 'Summer 2026' })).toHaveTextContent('Ended');
  });
});

describe('adding a season', () => {
  it('suggests the next Ramadan not added and adds it in one tap', async () => {
    api.createSeason.mockResolvedValue({});
    show();
    await card();
    const suggestion = within(addCard()).getByRole('button', { name: /Ramadan 2028/ });
    expect(suggestion).toHaveTextContent(/Jan 28(, 2028)? to Feb 25(, 2028)?, worked out for you/);

    await userEvent.click(suggestion);

    expect(api.createSeason).toHaveBeenCalledWith({ name: 'Ramadan 2028', start_date: '2028-01-28', end_date: '2028-02-25' });
    expect(await within(addCard()).findByRole('status')).toHaveTextContent('Ramadan 2028 added');
  });

  it('adds a season the admin names', async () => {
    api.createSeason.mockResolvedValue({});
    show();
    await card();
    await userEvent.type(within(addCard()).getByLabelText('Or name your own'), '  Summer break ');
    fireEvent.change(within(addCard()).getByLabelText('First day'), { target: { value: '2027-06-20' } });
    fireEvent.change(within(addCard()).getByLabelText('Last day'), { target: { value: '2027-08-31' } });

    await userEvent.click(within(addCard()).getByRole('button', { name: 'Add season' }));

    expect(api.createSeason).toHaveBeenCalledWith({ name: 'Summer break', start_date: '2027-06-20', end_date: '2027-08-31' });
    await waitFor(() => expect(within(addCard()).getByLabelText('Or name your own')).toHaveValue(''));
  });

  it('asks for what is missing, and shows what the server refuses', async () => {
    api.createSeason.mockRejectedValue(
      Object.assign(new Error('409'), {
        isAxiosError: true,
        response: { data: { error: 'There is already a season called Summer' } },
      }),
    );
    show();
    await card();
    const add = within(addCard()).getByRole('button', { name: 'Add season' });
    await userEvent.click(add);
    expect(within(addCard()).getByRole('alert')).toHaveTextContent('Name the season.');
    expect(api.createSeason).not.toHaveBeenCalled();

    await userEvent.type(within(addCard()).getByLabelText('Or name your own'), 'Summer');
    fireEvent.change(within(addCard()).getByLabelText('First day'), { target: { value: '2027-06-20' } });
    fireEvent.change(within(addCard()).getByLabelText('Last day'), { target: { value: '2027-08-31' } });
    await userEvent.click(add);
    await waitFor(() =>
      expect(within(addCard()).getByRole('alert')).toHaveTextContent('There is already a season called Summer'),
    );
  });
});
