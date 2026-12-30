import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import type { CategoryUnit, GoalWithProgress, GroupCompareResponse, UserGoalSummary } from '../../../../types';

const getGroupCompare = vi.fn();
const getSeasons = vi.fn();
vi.mock('../../../../api/seasons', () => ({ getSeasons: () => getSeasons() }));
const period = { periodKey: '2026-12', selectedDay: '2026-12-10', isToday: true };

vi.mock('../../../../api/dashboard', () => ({
  getGroupCompare: (...a: unknown[]) => getGroupCompare(...a),
}));
vi.mock('../../../../context/UserContext', () => ({
  useUserContext: () => ({ selectedUser: { id: 'me', group_id: 'grp', display_name: 'Me', avatar_color: '#000' } }),
}));
vi.mock('../../../../context/PeriodContext', () => ({
  usePeriodContext: () => ({ ...period }),
}));
vi.mock('../../../shell/shell', () => ({ useIsDesktop: () => false, useShell: () => ({}) }));

import GoalTypeRace from '../GoalTypeRace';

const unit = (name: string, to_base: number | null, is_main = false): CategoryUnit => ({
  id: name,
  name,
  to_base,
  is_main,
  sort_order: 0,
});
const quranUnits = [unit('pages', 1, true), unit('juz', 20), unit('hizb', 10), unit('surahs', null)];
const minutes = [unit('minutes', 1, true), unit('hours', 60)];

function goal(categoryId: string, name: string, units: CategoryUnit[], goal_type = 'accumulation'): GoalWithProgress {
  return {
    id: `g-${categoryId}-${Math.random()}`,
    category_id: categoryId,
    category: { id: categoryId, name, units },
    goal_type,
    status: 'active',
  } as GoalWithProgress;
}
const who = (id: string, name: string) => ({ id, display_name: name, avatar_color: '#000' });
const me = who('me', 'Me');
const layla = who('layla', 'Layla');
const omar = who('omar', 'Omar');
const sara = who('sara', 'Sara');
const adam = who('adam', 'Adam');

const users: UserGoalSummary[] = [
  { user: me, goals: [goal('quran', 'Quran', quranUnits), goal('learn', 'Learning', minutes), goal('weight', 'Weight', [unit('kg', 1, true)], 'measurement')], ended: [] },
  { user: layla, goals: [goal('quran', 'Quran', quranUnits), goal('fit', 'Fitness', minutes), goal('swim', 'Swimming', [unit('laps', 1, true)])], ended: [] },
  { user: omar, goals: [goal('quran', 'Quran', quranUnits)], ended: [] },
  { user: sara, goals: [goal('quran', 'Quran', quranUnits)], ended: [] },
  { user: adam, goals: [goal('learn', 'Learning', minutes), goal('fit', 'Fitness', minutes), goal('weight', 'Weight', [unit('kg', 1, true)], 'measurement')], ended: [] },
];

const steady = (perDay: number, last?: number) => [...Array(9).fill(perDay), last ?? perDay];
const member = (user: UserGoalSummary['user'], daily: number[]) => ({
  user,
  goal_count: 1,
  daily,
  total: daily.reduce((a, b) => a + b, 0),
});

function quranResponse(overrides: Partial<GroupCompareResponse> = {}): GroupCompareResponse {
  return {
    category: { id: 'quran', name: 'Quran', units: quranUnits },
    period_key: '2026-12',
    season: null,
    start_date: '2026-12-01',
    end_date: '2026-12-10',
    days: 10,
    members: [
      member(layla, steady(20, 6)), // 186
      member(me, steady(15)), // 150
      member(omar, steady(10, 52)), // 142
      member(sara, [0, 0, 0, 0, 0, 0, 0, 0, 0, 48]),
    ],
    unconverted: [{ user: omar, unit: 'surahs' }],
    ...overrides,
  };
}

function renderRace(props: { users?: UserGoalSummary[]; onSeason?: (eyebrow: string | null) => void } = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const ui = (u: UserGoalSummary[]) => (
    <QueryClientProvider client={queryClient}>
      <GoalTypeRace users={u} currentUserId="me" onSeason={props.onSeason} />
    </QueryClientProvider>
  );
  const result = render(ui(props.users ?? users));
  return { ...result, rerenderWith: (u: UserGoalSummary[]) => result.rerender(ui(u)) };
}

const typeButton = () => screen.getByRole('button', { name: /^Goal type/ });
const unitButton = () => screen.getByRole('button', { name: /^Show in/ });

beforeEach(() => {
  getGroupCompare.mockReset();
  getGroupCompare.mockResolvedValue(quranResponse());
  getSeasons.mockReset();
  getSeasons.mockResolvedValue([]);
  Object.assign(period, { periodKey: '2026-12', selectedDay: '2026-12-10', isToday: true });
});

describe('GoalTypeRace', () => {
  it('opens on your most-tracked comparable type, in its main unit', async () => {
    renderRace();
    expect(typeButton()).toHaveTextContent('Quran');
    expect(unitButton()).toHaveTextContent('pages');
    await waitFor(() => expect(getGroupCompare).toHaveBeenCalledWith('quran', '2026-12', '2026-12-10'));
    expect(await screen.findByText('Pages this month, running total')).toBeInTheDocument();
  });

  it('says where you stand', async () => {
    renderRace();
    expect(await screen.findByText('You are 2nd, 36 pages behind Layla')).toBeInTheDocument();
  });

  it('draws one line per person with an end label, and describes the chart', async () => {
    renderRace();
    const chart = await screen.findByRole('img', { name: /Running total of Quran in pages/ });
    expect(chart).toHaveAttribute('aria-label', expect.stringContaining('Layla 186, You 150, Omar 142, Sara 48'));
    expect(chart.querySelectorAll('polyline')).toHaveLength(4);
    for (const label of ['Layla 186', 'You 150', 'Omar 142', 'Sara 48']) {
      expect(within(chart as unknown as HTMLElement).getByText(label)).toBeInTheDocument();
    }
    expect(within(chart as unknown as HTMLElement).getByText('Dec 1')).toBeInTheDocument();
    expect(within(chart as unknown as HTMLElement).getByText('Today')).toBeInTheDocument();
  });

  it('labels the end of the chart with the date when not viewing today', async () => {
    Object.assign(period, { selectedDay: '2026-12-08', isToday: false });
    getGroupCompare.mockResolvedValue(
      quranResponse({ end_date: '2026-12-08', days: 8, members: [member(me, [1, 1, 1, 1, 1, 1, 1, 1]), member(layla, [2, 2, 2, 2, 2, 2, 2, 2])] }),
    );
    renderRace();
    const chart = await screen.findByRole('img', { name: /December 1 to 8/ });
    expect(within(chart as unknown as HTMLElement).getByText('Dec 8')).toBeInTheDocument();
    expect(within(chart as unknown as HTMLElement).queryByText('Today')).not.toBeInTheDocument();
    expect(getGroupCompare).toHaveBeenCalledWith('quran', '2026-12', '2026-12-08');
  });

  it('shows pace, fastest first, with the footnote', async () => {
    renderRace();
    const pace = await screen.findByRole('region', { name: 'Pages a day, last 7 days' });
    const rows = within(pace).getAllByRole('listitem').map((li) => li.textContent);
    // Layla 126/7 = 18, Omar 112/7 = 16, You 15, Sara 48/7 = 6.9
    expect(rows).toEqual(['Layla18', 'Omar16', 'You15', 'Sara6.9']);
    expect(within(pace).getByText(/Every entry is converted, whatever unit it was logged in\./)).toBeInTheDocument();
  });

  it('names the person whose unit has no rate in the footnote', async () => {
    renderRace();
    expect(await screen.findByText(/Omar logs in surahs, which has no rate yet\./)).toBeInTheDocument();
  });

  describe('headline', () => {
    it('says by how much you lead', async () => {
      getGroupCompare.mockResolvedValue(quranResponse({ members: [member(me, steady(20, 6)), member(layla, steady(15)), member(omar, steady(10))] }));
      renderRace();
      expect(await screen.findByText('You lead by 36 pages')).toBeInTheDocument();
    });

    it('names the leader when you have no line', async () => {
      getGroupCompare.mockResolvedValue(quranResponse({ members: [member(layla, steady(20, 6)), member(omar, steady(10))] }));
      renderRace();
      expect(await screen.findByText('Layla leads with 186 pages')).toBeInTheDocument();
    });

    it('is level when you are tied', async () => {
      getGroupCompare.mockResolvedValue(quranResponse({ members: [member(layla, steady(15)), member(me, steady(15))] }));
      renderRace();
      expect(await screen.findByText('You are level with Layla for 1st')).toBeInTheDocument();
    });
  });

  describe('goal type sheet', () => {
    it('groups the types and marks the selected one', async () => {
      const user = userEvent.setup();
      renderRace();
      await user.click(typeButton());
      const sheet = await screen.findByRole('dialog', { name: 'Goal type' });

      const headings = within(sheet).getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
      expect(headings).toEqual(['Your goal types', 'Others in the family', 'Nothing to compare yet']);

      const quran = within(sheet).getByRole('button', { name: /Quran/ });
      expect(quran).toHaveAttribute('aria-pressed', 'true');
      expect(quran).toHaveTextContent('4 people · pages + 3 more');
      expect(within(sheet).getByRole('button', { name: /Learning/ })).toHaveAttribute('aria-pressed', 'false');
      expect(within(sheet).getByRole('button', { name: /Fitness/ })).toHaveTextContent('2 people · minutes + 1 more');
      expect(within(sheet).getByText(/Most-tracked types come first/)).toBeInTheDocument();
    });

    it('disables types only one person tracks and compares measurement progress from zero', async () => {
      const user = userEvent.setup();
      renderRace();
      await user.click(typeButton());
      const sheet = await screen.findByRole('dialog', { name: 'Goal type' });
      const swimming = within(sheet).getByRole('button', { name: /Swimming/ });
      expect(swimming).toBeDisabled();
      expect(swimming).toHaveTextContent('1 person · laps');
      const weight = within(sheet).getByRole('button', { name: /Weight/ });
      expect(weight).toBeEnabled();
      getGroupCompare.mockResolvedValue(quranResponse({
        category: { id: 'weight', name: 'Weight', units: [unit('kg', 1, true)] },
        members: [member(me, [2, 0, -1]), member(adam, [-1, 0, 0])],
        unconverted: [],
        days: 3,
        end_date: '2026-12-03',
      }));
      await user.click(weight);
      const chart = await screen.findByRole('img', { name: /Change from starting readings for Weight in kg/ });
      expect(chart).toHaveAttribute('aria-label', expect.stringContaining('You 1, Adam -1'));
      const lines = [...chart.querySelectorAll('polyline')].map((line) => line.getAttribute('points')!.split(' '));
      expect(lines.map((points) => points.length)).toEqual([4, 4]);
      expect(lines[0][0]).toBe(lines[1][0]);
    });

    it('filters by the search text and says when nothing matches', async () => {
      const user = userEvent.setup();
      renderRace();
      await user.click(typeButton());
      const sheet = await screen.findByRole('dialog', { name: 'Goal type' });
      const search = within(sheet).getByRole('searchbox', { name: 'Search goal types' });

      await user.type(search, 'fit');
      expect(within(sheet).getByRole('button', { name: /Fitness/ })).toBeInTheDocument();
      expect(within(sheet).queryByRole('button', { name: /Quran/ })).not.toBeInTheDocument();
      expect(within(sheet).queryByText('Your goal types')).not.toBeInTheDocument();
      expect(within(sheet).getByText('Others in the family')).toBeInTheDocument();

      await user.clear(search);
      await user.type(search, 'zzz');
      expect(within(sheet).getByText('No goal types match.')).toBeInTheDocument();
    });

    it('picking a type loads it in its main unit and closes the sheet', async () => {
      const user = userEvent.setup();
      getGroupCompare.mockImplementation(async (categoryId: string) =>
        categoryId === 'quran'
          ? quranResponse()
          : {
              category: { id: 'fit', name: 'Fitness', units: minutes },
              period_key: '2026-12',
              start_date: '2026-12-01',
              end_date: '2026-12-10',
              days: 10,
              members: [member(layla, steady(30)), member(adam, steady(20))],
              unconverted: [],
            },
      );
      renderRace();
      await screen.findByText('You are 2nd, 36 pages behind Layla');

      // Switch the unit first: picking a type resets it
      await user.click(unitButton());
      await user.click(within(await screen.findByRole('dialog', { name: 'Show Quran in' })).getByRole('button', { name: /juz/ }));
      expect(unitButton()).toHaveTextContent('juz');

      await user.click(typeButton());
      await user.click(within(await screen.findByRole('dialog', { name: 'Goal type' })).getByRole('button', { name: /Fitness/ }));

      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(getGroupCompare).toHaveBeenCalledWith('fit', '2026-12', '2026-12-10');
      expect(typeButton()).toHaveTextContent('Fitness');
      expect(unitButton()).toHaveTextContent('minutes');
      expect(await screen.findByText('Layla leads with 300 minutes')).toBeInTheDocument();
    });

    it('closes with Done', async () => {
      const user = userEvent.setup();
      renderRace();
      await user.click(typeButton());
      const sheet = await screen.findByRole('dialog', { name: 'Goal type' });
      await user.click(within(sheet).getByRole('button', { name: 'Done' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    });
  });

  describe('unit sheet', () => {
    it('lists units with a rate and, apart, units without', async () => {
      const user = userEvent.setup();
      renderRace();
      await user.click(unitButton());
      const sheet = await screen.findByRole('dialog', { name: 'Show Quran in' });

      const headings = within(sheet).getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
      expect(headings).toEqual(['Units with a rate', 'No rate yet']);
      expect(within(sheet).getByRole('button', { name: /^pages/ })).toHaveTextContent('Main unit');
      expect(within(sheet).getByRole('button', { name: /juz/ })).toHaveTextContent('1 juz = 20 pages');
      const surahs = within(sheet).getByRole('button', { name: /surahs/ });
      expect(surahs).toBeDisabled();
      expect(surahs).toHaveTextContent(/Can.t convert until the admin sets a rate/);
      expect(within(sheet).getByText(/An admin can add or fix one in Manage group\./)).toBeInTheDocument();
      expect(within(sheet).queryByRole('searchbox')).not.toBeInTheDocument();
    });

    it('converts every number into the chosen unit', async () => {
      const user = userEvent.setup();
      renderRace();
      await screen.findByText('You are 2nd, 36 pages behind Layla');
      await user.click(unitButton());
      await user.click(within(await screen.findByRole('dialog', { name: 'Show Quran in' })).getByRole('button', { name: /juz/ }));

      // 186 / 20 = 9.3, 150 / 20 = 7.5, gap 36 / 20 = 1.8
      expect(await screen.findByText('You are 2nd, 1.8 juz behind Layla')).toBeInTheDocument();
      expect(screen.getByText('Juz this month, running total')).toBeInTheDocument();
      const chart = screen.getByRole('img', { name: /Running total of Quran in juz/ });
      expect(within(chart as unknown as HTMLElement).getByText('Layla 9.3')).toBeInTheDocument();
      expect(within(chart as unknown as HTMLElement).getByText('You 7.5')).toBeInTheDocument();
      const pace = screen.getByRole('region', { name: 'Juz a day, last 7 days' });
      expect(within(pace).getAllByRole('listitem')[0]).toHaveTextContent('Layla0.9');
      expect(within(pace).getByText(/1 juz = 20 pages\./)).toBeInTheDocument();
      // Same query: converting happens on the client
      expect(getGroupCompare).toHaveBeenCalledTimes(1);
    });

    it('does not pick a unit with no rate', async () => {
      const user = userEvent.setup();
      renderRace();
      await user.click(unitButton());
      const sheet = await screen.findByRole('dialog', { name: 'Show Quran in' });
      fireEvent.click(within(sheet).getByRole('button', { name: /surahs/ }));
      // Still open, still on the main unit
      expect(within(sheet).getByRole('button', { name: /^pages/ })).toHaveAttribute('aria-pressed', 'true');
      await user.click(within(sheet).getByRole('button', { name: 'Done' }));
      await waitFor(() => expect(unitButton()).toHaveTextContent('pages'));
    });
  });

  describe('states', () => {
    it('shows skeletons while the comparison loads', () => {
      getGroupCompare.mockReturnValue(new Promise(() => {}));
      const { container } = renderRace();
      expect(container.querySelectorAll('.MuiSkeleton-root').length).toBeGreaterThan(0);
      expect(typeButton()).toHaveTextContent('Quran');
    });

    it('says when the comparison could not load', async () => {
      getGroupCompare.mockRejectedValue(new Error('boom'));
      renderRace();
      expect(await screen.findByText('Could not load the comparison.')).toBeInTheDocument();
    });

    it('says there is nothing to compare when no type has two people', () => {
      const lonely: UserGoalSummary[] = [
        { user: me, goals: [goal('quran', 'Quran', quranUnits)], ended: [] },
        { user: layla, goals: [goal('fit', 'Fitness', minutes)], ended: [] },
        { user: omar, goals: [goal('weight', 'Weight', [unit('kg', 1, true)], 'measurement')], ended: [] },
      ];
      renderRace({ users: lonely });
      expect(screen.getByText('Nothing to compare yet. A goal type needs two people this month.')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Goal type/ })).not.toBeInTheDocument();
      expect(getGroupCompare).not.toHaveBeenCalled();
    });

    it('falls back to the default type when the selected one goes away', async () => {
      const user = userEvent.setup();
      getGroupCompare.mockImplementation(async (categoryId: string) =>
        categoryId === 'quran'
          ? quranResponse()
          : {
              category: { id: 'learn', name: 'Learning', units: minutes },
              period_key: '2026-12',
              start_date: '2026-12-01',
              end_date: '2026-12-10',
              days: 10,
              members: [member(me, steady(5)), member(adam, steady(4))],
              unconverted: [],
            },
      );
      const { rerenderWith } = renderRace();
      await user.click(typeButton());
      await user.click(within(await screen.findByRole('dialog', { name: 'Goal type' })).getByRole('button', { name: /Fitness/ }));
      await waitFor(() => expect(typeButton()).toHaveTextContent('Fitness'));

      // Next month nobody tracks Fitness any more
      rerenderWith(users.map((u) => ({ ...u, goals: u.goals.filter((g) => g.category?.id !== 'fit') })));
      await waitFor(() => expect(typeButton()).toHaveTextContent('Quran'));
    });
  });
});

describe('GoalTypeRace over a season', () => {
  const ramadan = { id: 'r', name: 'Ramadan 2027', start_date: '2027-02-08', end_date: '2027-03-08', goal_count: 0, people: [] };
  const summer = { ...ramadan, id: 's', name: 'Summer break', start_date: '2027-06-20', end_date: '2027-08-31' };
  const response = () =>
    quranResponse({
      period_key: null,
      season: { id: 'r', name: 'Ramadan 2027' },
      start_date: '2027-02-08',
      end_date: '2027-02-17',
    });
  const overButton = () => screen.findByRole('button', { name: /^Over/ });

  beforeEach(() => {
    Object.assign(period, { periodKey: '2027-02', selectedDay: '2027-02-17', isToday: true });
    getSeasons.mockResolvedValue([ramadan, summer]);
    getGroupCompare.mockResolvedValue(response());
  });

  it('opens on the season that is running, and says what it counts', async () => {
    const onSeason = vi.fn();
    renderRace({ onSeason });

    expect(await screen.findByText('Counts every Quran log since Feb 8, whichever goal it was for.', { exact: false })).toBeInTheDocument();
    expect(screen.getByText('Pages since Feb 8, running total')).toBeInTheDocument();
    expect(await overButton()).toHaveTextContent('Ramadan');
    expect(getGroupCompare).toHaveBeenCalledWith('quran', { seasonId: 'r' }, '2027-02-17');
    expect(getGroupCompare).toHaveBeenCalledTimes(1);
    expect(onSeason).toHaveBeenLastCalledWith('Ramadan · day 10 of 29');
  });

  it('offers the month and the seasons that have started, and switches to the month', async () => {
    renderRace();
    await userEvent.click(await overButton());
    const sheet = screen.getByRole('dialog', { name: 'Over' });
    expect(within(sheet).getByRole('button', { name: /Ramadan 2027/ })).toBeInTheDocument();
    expect(within(sheet).queryByRole('button', { name: /Summer break/ })).not.toBeInTheDocument();
    getGroupCompare.mockResolvedValue(quranResponse());

    await userEvent.click(within(sheet).getByRole('button', { name: /^February/ }));

    await waitFor(() => expect(getGroupCompare).toHaveBeenCalledWith('quran', '2027-02', '2027-02-17'));
    expect(await screen.findByText('Pages this month, running total')).toBeInTheDocument();
  });

  it('shows the month once a season is over, with the past one still to pick', async () => {
    Object.assign(period, { periodKey: '2027-04', selectedDay: '2027-04-02' });
    getGroupCompare.mockResolvedValue(quranResponse());
    renderRace();
    expect(await overButton()).toHaveTextContent('April');
    expect(getGroupCompare).toHaveBeenCalledWith('quran', '2027-04', '2027-04-02');

    getGroupCompare.mockResolvedValue({ ...response(), end_date: '2027-03-08' });
    await userEvent.click(await overButton());
    await userEvent.click(screen.getByRole('button', { name: /Ramadan 2027/ }));

    await waitFor(() => expect(getGroupCompare).toHaveBeenCalledWith('quran', { seasonId: 'r' }, '2027-04-02'));
  });

  it('has no Over button before any season has started', async () => {
    Object.assign(period, { periodKey: '2027-01', selectedDay: '2027-01-05' });
    getGroupCompare.mockResolvedValue(quranResponse());
    renderRace();
    await screen.findByText('Pages this month, running total');
    expect(screen.queryByRole('button', { name: /^Over/ })).not.toBeInTheDocument();
  });
});
