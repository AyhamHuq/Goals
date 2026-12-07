import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { vi, describe, it, expect, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ desktop: true }));
const showToast = vi.fn();
const api = {
  getInsights: vi.fn(),
  getManageMembers: vi.fn(),
  nudgeMember: vi.fn(),
  getCurrentChallenge: vi.fn(),
  getChallengeHistory: vi.fn(),
  startChallenge: vi.fn(),
  setChallengeLeader: vi.fn(),
  confirmChallengeWinner: vi.fn(),
  cancelChallenge: vi.fn(),
  getManageSettings: vi.fn(),
  updateManageSettings: vi.fn(),
  getNotificationStats: vi.fn(),
  getExports: vi.fn(),
  createExport: vi.fn(),
};

vi.mock('../../Toast', () => ({ useToast: () => ({ showToast }) }));
vi.mock('../../shell/shell', () => ({ useIsDesktop: () => h.desktop, useShell: () => ({}) }));
vi.mock('../../../context/UserContext', () => ({ useUserContext: () => ({ selectedUser: { id: 'me', role: 'admin' } }) }));
vi.mock('../../../hooks/useDashboard', () => ({
  usePersonalDashboard: () => ({ isLoading: false, isError: false, isSuccess: true, data: { goals: [] } }),
}));
vi.mock('../../../api/manage', () => ({
  getInsights: (...a: unknown[]) => api.getInsights(...a),
  getManageMembers: () => api.getManageMembers(),
  nudgeMember: (...a: unknown[]) => api.nudgeMember(...a),
  getCurrentChallenge: () => api.getCurrentChallenge(),
  getChallengeHistory: () => api.getChallengeHistory(),
  startChallenge: (...a: unknown[]) => api.startChallenge(...a),
  setChallengeLeader: (...a: unknown[]) => api.setChallengeLeader(...a),
  confirmChallengeWinner: (...a: unknown[]) => api.confirmChallengeWinner(...a),
  cancelChallenge: (...a: unknown[]) => api.cancelChallenge(...a),
  getManageSettings: () => api.getManageSettings(),
  updateManageSettings: (...a: unknown[]) => api.updateManageSettings(...a),
  getNotificationStats: () => api.getNotificationStats(),
  getExports: () => api.getExports(),
  createExport: (...a: unknown[]) => api.createExport(...a),
  exportDownloadUrl: (id: string) => `/api/manage/exports/${id}/download`,
}));

import InsightsSection from '../insights/InsightsSection';
import ChallengesSection from '../challenges/ChallengesSection';
import RemindersSection from '../reminders/RemindersSection';
import ExportSection from '../export/ExportSection';

function renderSection(node: React.ReactElement) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>{node}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const member = (over: Record<string, unknown> = {}) => ({
  id: 'm1', display_name: 'Layla', avatar_color: '#8B5A2B', role: 'member', claimed: true, sign_in: ['email'],
  reminders_on: true, reminder_hour: 20, devices: 1, last_logged_on: '2026-12-01', days_since_log: 0, inactive: false,
  nudged_today: false, days_logged: 15, days_possible: 17, entries: 54, avg_progress: 88, ...over,
});

const insights = (over: Record<string, unknown> = {}) => ({
  today: '2026-12-17',
  range: { key: 'month', label: 'December', from: '2026-12-01', to: '2026-12-17', prev: { from: '2026-11-01', to: '2026-11-17', label: 'November' } },
  kpis: {
    active: { count: 5, total: 6, most_inactive: { user_id: 'm2', display_name: 'Maryam', days: 4 } },
    avg_progress: { pct: 68, prev_pct: 62, delta: 6, compare_label: 'November' },
    entries: { count: 214, prev: 181, change_pct: 18 },
    closed_out: { pct: 71, days: 72, possible: 102, prev_pct: 71 },
    cheers: { count: 96, prev: 84, change_pct: 14 },
  },
  series: { granularity: 'day', points: [{ date: '2026-12-01', entries: 11, closed_out: 4 }, { date: '2026-12-02', entries: 13, closed_out: 5 }] },
  when: { cells: [[0, 1, 2, 3, 4, 5, 6], [0, 0, 0, 0, 0, 0, 0], [1, 1, 1, 1, 1, 1, 1], [9, 0, 0, 0, 0, 0, 0]], busiest: ['late', 'morning'] },
  reminder_hour: 20,
  members: [member(), member({ id: 'm2', display_name: 'Maryam', inactive: true, days_since_log: 4, days_logged: 8, avg_progress: 40 })],
  ...over,
});

beforeEach(() => {
  h.desktop = true;
  showToast.mockReset();
  Object.values(api).forEach((fn) => fn.mockReset());
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn() }, configurable: true });
});

describe('InsightsSection', () => {
  beforeEach(() => api.getInsights.mockResolvedValue(insights()));

  it('shows the key numbers with how they moved', async () => {
    renderSection(<InsightsSection />);
    expect(await screen.findByText('5 of 6')).toBeInTheDocument();
    expect(screen.getByText('Maryam inactive 4 days')).toBeInTheDocument();
    expect(screen.getByText('68%')).toBeInTheDocument();
    expect(screen.getByText('+6 vs November pace')).toBeInTheDocument();
    expect(screen.getByText('214')).toBeInTheDocument();
    expect(screen.getByText('+18% vs November')).toBeInTheDocument();
    expect(screen.getByText('Same as November')).toBeInTheDocument(); // days closed out: 71 vs 71
    expect(screen.getByText('96')).toBeInTheDocument(); // cheers, desktop only
  });

  it('asks for another range when one is picked', async () => {
    renderSection(<InsightsSection />);
    await screen.findByText('5 of 6');
    await userEvent.click(screen.getByRole('tab', { name: 'This week' }));
    await waitFor(() => expect(api.getInsights).toHaveBeenLastCalledWith('week'));
    expect(screen.getByRole('tab', { name: 'All time' })).toBeInTheDocument();
  });

  it('describes when people log, using the reminder hour', async () => {
    renderSection(<InsightsSection />);
    expect(await screen.findByText(/Busiest After 9 PM and 5–9 AM/)).toHaveTextContent('Reminders go out at 8 PM');
  });

  it('offers Send a nudge to inactive members and View to the rest', async () => {
    api.nudgeMember.mockResolvedValue(undefined);
    renderSection(<InsightsSection />);
    expect(await screen.findByRole('button', { name: "View Layla's goals" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Send a nudge to Maryam' }));
    await waitFor(() => expect(api.nudgeMember).toHaveBeenCalledWith('m2'));
    expect(showToast).toHaveBeenCalledWith(expect.objectContaining({ message: 'Nudged Maryam' }));
    expect(await screen.findByRole('button', { name: 'Send a nudge to Maryam' })).toBeDisabled(); // once a day
  });

  it('explains why a nudge failed', async () => {
    api.nudgeMember.mockRejectedValue(
      Object.assign(new Error('409'), { isAxiosError: true, response: { status: 409, data: { error: 'no_devices' } } }),
    );
    renderSection(<InsightsSection />);
    await userEvent.click(await screen.findByRole('button', { name: 'Send a nudge to Maryam' }));
    await waitFor(() =>
      expect(showToast).toHaveBeenCalledWith(expect.objectContaining({ severity: 'error', message: expect.stringContaining("hasn't turned notifications on") })),
    );
  });

  it('says so when the member is not taking nudges right now', async () => {
    api.nudgeMember.mockRejectedValue(
      Object.assign(new Error('409'), { isAxiosError: true, response: { status: 409, data: { error: 'not_now' } } }),
    );
    renderSection(<InsightsSection />);
    await userEvent.click(await screen.findByRole('button', { name: 'Send a nudge to Maryam' }));
    await waitFor(() =>
      expect(showToast).toHaveBeenCalledWith(
        expect.objectContaining({ severity: 'error', message: "Maryam isn't taking nudges right now" }),
      ),
    );
  });

  it('opens a member’s goals from View', async () => {
    renderSection(<InsightsSection />);
    await userEvent.click(await screen.findByRole('button', { name: "View Layla's goals" }));
    expect(await screen.findByRole('heading', { name: "Layla's goals" })).toBeInTheDocument();
  });

  it('leaves out the cheers tile and All time on a phone', async () => {
    h.desktop = false;
    renderSection(<InsightsSection />);
    await screen.findByText('5 of 6');
    expect(screen.queryByText('Cheers given')).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'All time' })).not.toBeInTheDocument();
  });
});

describe('ChallengesSection', () => {
  const standings = [
    { user_id: 'm1', display_name: 'Layla', avatar_color: '#8B5A2B', days_closed: 13, days_so_far: 15, goals: [{ id: 'g1', title: 'Quran', target_value: 200, unit: 'pages', percentage: 80 }], progress: 81, is_leader: true },
    { user_id: 'm2', display_name: 'Omar', avatar_color: '#2F6B5A', days_closed: 11, days_so_far: 15, goals: [], progress: 52, is_leader: false },
  ];
  const challenge = (over: Record<string, unknown> = {}) => ({
    id: 'c1', group_id: 'g1', start_date: '2026-11-17', end_date: '2026-12-07', status: 'active', gift_card_name: 'Coffee',
    gift_card_amount: '25', leader_id: 'm1', leader_name: 'Layla', leader_set_by_name: 'Omar',
    leader_set_at: new Date(Date.now() - 3 * 86_400_000).toISOString(), days_remaining: 6, total_days: 21, ...over,
  });

  beforeEach(() => {
    api.getChallengeHistory.mockResolvedValue([
      { id: 'old', start_date: '2026-11-03', end_date: '2026-11-23', status: 'completed', gift_card_name: 'Coffee', gift_card_amount: '25', players: 6, winner_id: 'm1', winner_name: 'Layla' },
    ]);
  });

  it('lets the admin start one, with the amount as digits', async () => {
    api.getCurrentChallenge.mockResolvedValue({ challenge: null, standings: [] });
    api.startChallenge.mockResolvedValue(undefined);
    renderSection(<ChallengesSection />);

    const start = await screen.findByRole('button', { name: 'Start challenge' });
    expect(start).toBeDisabled(); // no gift card named yet
    await userEvent.type(screen.getByLabelText('Gift card'), 'Bookshop');
    await userEvent.click(screen.getByRole('radio', { name: '7 days' }));
    await userEvent.click(start);

    await waitFor(() => expect(api.startChallenge).toHaveBeenCalledWith({ gift_card_name: 'Bookshop', gift_card_amount: '25', duration_days: 7 }));
    expect(screen.getByText('Layla won')).toBeInTheDocument(); // past challenges
  });

  it('takes a custom length', async () => {
    api.getCurrentChallenge.mockResolvedValue({ challenge: null, standings: [] });
    api.startChallenge.mockResolvedValue(undefined);
    renderSection(<ChallengesSection />);
    await userEvent.type(await screen.findByLabelText('Gift card'), 'Tea');
    await userEvent.click(screen.getByRole('radio', { name: 'Custom' }));
    const days = screen.getByLabelText('Days');
    await userEvent.clear(days);
    await userEvent.type(days, '30');
    await userEvent.click(screen.getByRole('button', { name: 'Start challenge' }));
    await waitFor(() => expect(api.startChallenge).toHaveBeenCalledWith(expect.objectContaining({ duration_days: 30 })));
  });

  it('while one runs, shows the standings, who set the leader, and locks starting another', async () => {
    api.getCurrentChallenge.mockResolvedValue({ challenge: challenge(), standings });
    renderSection(<ChallengesSection />);
    expect(await screen.findByText('Set the current leader')).toBeInTheDocument();
    expect(screen.getByText(/In progress · 6 days left/)).toBeInTheDocument();
    expect(screen.getByText(/by Omar/)).toBeInTheDocument();
    expect(screen.getByText('13 of 15 days')).toBeInTheDocument();
    expect(within(screen.getByRole('row', { name: /Layla/ })).getByText('Leader')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start challenge' })).toBeDisabled();
  });

  it('makes someone else the leader', async () => {
    api.getCurrentChallenge.mockResolvedValue({ challenge: challenge(), standings });
    api.setChallengeLeader.mockResolvedValue(undefined);
    renderSection(<ChallengesSection />);
    await userEvent.click(await screen.findByRole('button', { name: 'Make Omar the leader' }));
    await waitFor(() => expect(api.setChallengeLeader).toHaveBeenCalledWith('c1', 'm2'));
  });

  it('confirms the leader as winner once it has ended, or whoever is picked instead', async () => {
    api.getCurrentChallenge.mockResolvedValue({ challenge: challenge({ status: 'judging', days_remaining: 0 }), standings });
    api.confirmChallengeWinner.mockResolvedValue(undefined);
    renderSection(<ChallengesSection />);

    expect(await screen.findByText('Pick the winner')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Confirm Layla as winner' }));
    await waitFor(() => expect(api.confirmChallengeWinner).toHaveBeenCalledWith('c1', 'm1'));

    await userEvent.click(screen.getByRole('button', { name: 'Pick Omar as the winner' }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm Omar as winner' }));
    await waitFor(() => expect(api.confirmChallengeWinner).toHaveBeenLastCalledWith('c1', 'm2'));
  });

  it('cancels only after confirming', async () => {
    api.getCurrentChallenge.mockResolvedValue({ challenge: challenge(), standings });
    api.cancelChallenge.mockResolvedValue(undefined);
    renderSection(<ChallengesSection />);
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel challenge' }));
    expect(api.cancelChallenge).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel challenge' }));
    await waitFor(() => expect(api.cancelChallenge).toHaveBeenCalledWith('c1'));
  });

  it('shows the server message when something fails', async () => {
    api.getCurrentChallenge.mockResolvedValue({ challenge: challenge(), standings });
    api.setChallengeLeader.mockRejectedValue(
      Object.assign(new Error('409'), { isAxiosError: true, response: { status: 409, data: { error: 'The challenge is not in the right state for that' } } }),
    );
    renderSection(<ChallengesSection />);
    await userEvent.click(await screen.findByRole('button', { name: 'Make Omar the leader' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/not in the right state/);
  });
});

describe('RemindersSection', () => {
  const settings = {
    reminder_default_enabled: true,
    reminder_default_hour: 20,
    closeout_reminder_enabled: false,
    closeout_hour: 21,
    default_smart_timing: true,
    default_quiet_start: 22,
    default_quiet_end: 7,
    share_finishes_enabled: true,
    weekly_recap_enabled: false,
  };
  const members = {
    inactive_after_days: 3,
    members: [
      member({ id: 'me', display_name: 'Omar' }),
      member({ id: 'm1', display_name: 'Layla', reminder_hour: 7 }),
      member({ id: 'm2', display_name: 'Maryam', reminders_on: false, inactive: true, days_since_log: 4, last_logged_on: '2026-12-13' }),
    ],
  };

  beforeEach(() => {
    api.getManageSettings.mockResolvedValue(settings);
    api.getManageMembers.mockResolvedValue(members);
    api.getNotificationStats.mockResolvedValue({ checkins_sent_7d: 38, led_to_log_2h_pct: 61 });
  });

  it('shows how the last 7 days of check-ins went', async () => {
    renderSection(<RemindersSection />);
    const stats = within(await screen.findByRole('region', { name: 'Last 7 days' }));
    expect(stats.getByText('38')).toBeInTheDocument();
    expect(stats.getByText('check-ins sent, last 7 days')).toBeInTheDocument();
    expect(stats.getByText('61%')).toBeInTheDocument();
    expect(stats.getByText('led to a log within 2 hours')).toBeInTheDocument();
  });

  it('shows a dash for the share when nothing was sent, and survives a stats failure', async () => {
    api.getNotificationStats.mockResolvedValue({ checkins_sent_7d: 0, led_to_log_2h_pct: null });
    const view = renderSection(<RemindersSection />);
    expect(await within(await screen.findByRole('region', { name: 'Last 7 days' })).findByText('–')).toBeInTheDocument();
    view.unmount();

    api.getNotificationStats.mockRejectedValue(new Error('boom'));
    renderSection(<RemindersSection />);
    expect(await screen.findByText('Who has them on · 2 of 3')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Last 7 days' })).not.toBeInTheDocument();
  });

  it('saves the defaults for new members: smart timing and quiet hours', async () => {
    api.updateManageSettings.mockResolvedValue(settings);
    renderSection(<RemindersSection />);
    const defaults = within(await screen.findByRole('region', { name: 'Defaults for new members' }));
    expect(defaults.getByRole('switch', { name: 'Smart timing' })).toBeChecked();
    await userEvent.click(defaults.getByRole('switch', { name: 'Smart timing' }));
    await waitFor(() => expect(api.updateManageSettings).toHaveBeenCalledWith({ default_smart_timing: false }));

    await userEvent.click(defaults.getByRole('button', { name: /10 PM – 7 AM/ }));
    fireEvent.change(defaults.getByLabelText('Quiet hours start'), { target: { value: '23' } });
    await waitFor(() => expect(api.updateManageSettings).toHaveBeenLastCalledWith({ default_quiet_start: 23 }));
    fireEvent.change(defaults.getByLabelText('Quiet hours end'), { target: { value: '6' } });
    await waitFor(() => expect(api.updateManageSettings).toHaveBeenLastCalledWith({ default_quiet_end: 6 }));
  });

  it('saves the group switches: share finishes, weekly recap and close-out', async () => {
    api.updateManageSettings.mockResolvedValue(settings);
    renderSection(<RemindersSection />);
    const group = within(await screen.findByRole('region', { name: 'For the whole group' }));
    expect(group.getByRole('switch', { name: 'Share finishes with the group' })).toBeChecked();
    expect(group.getByRole('switch', { name: 'Weekly recap email' })).not.toBeChecked();
    expect(group.getByRole('switch', { name: 'Remind before a day closes' })).not.toBeChecked();

    await userEvent.click(group.getByRole('switch', { name: 'Share finishes with the group' }));
    await waitFor(() => expect(api.updateManageSettings).toHaveBeenLastCalledWith({ share_finishes_enabled: false }));
    await userEvent.click(group.getByRole('switch', { name: 'Weekly recap email' }));
    await waitFor(() => expect(api.updateManageSettings).toHaveBeenLastCalledWith({ weekly_recap_enabled: true }));
  });

  it('shows the group defaults and who has reminders on', async () => {
    renderSection(<RemindersSection />);
    expect(await screen.findByText('Who has them on · 2 of 3')).toBeInTheDocument();
    const list = within(screen.getByRole('region', { name: 'Who has reminders on' }));
    expect(list.getByText('7 AM')).toBeInTheDocument();
    expect(screen.getByText('Off')).toBeInTheDocument();
    expect(screen.getByText('4 days ago')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Daily reminder for new members' })).toBeChecked();
    expect(screen.getByRole('switch', { name: 'Remind before a day closes' })).not.toBeChecked();
  });

  it('saves the close-out switch and a new default hour', async () => {
    api.updateManageSettings.mockResolvedValue({ ...settings, closeout_reminder_enabled: true });
    renderSection(<RemindersSection />);
    await userEvent.click(await screen.findByRole('switch', { name: 'Remind before a day closes' }));
    await waitFor(() => expect(api.updateManageSettings).toHaveBeenCalledWith({ closeout_reminder_enabled: true }));

    await userEvent.click(within(screen.getByRole('group', { name: 'Default reminder time' })).getByRole('button', { name: '7 AM' }));
    await waitFor(() => expect(api.updateManageSettings).toHaveBeenLastCalledWith({ reminder_default_hour: 7 }));
  });

  it('nudges the member who has gone quiet, never the admin themself', async () => {
    api.nudgeMember.mockResolvedValue(undefined);
    renderSection(<RemindersSection />);
    await userEvent.click(await screen.findByRole('button', { name: 'Nudge Maryam' }));
    await waitFor(() => expect(api.nudgeMember).toHaveBeenCalledWith('m2'));
  });

  it.each([
    ['no_devices', "Maryam hasn't turned notifications on"],
    ['already_nudged', 'Maryam was already nudged today'],
    ['not_now', "Maryam isn't taking nudges right now"],
  ])('explains a refused nudge (%s)', async (code, message) => {
    api.nudgeMember.mockRejectedValue(
      Object.assign(new Error('409'), { isAxiosError: true, response: { status: 409, data: { error: code } } }),
    );
    renderSection(<RemindersSection />);
    await userEvent.click(await screen.findByRole('button', { name: 'Nudge Maryam' }));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith({ severity: 'error', message }));
  });
});

describe('ExportSection', () => {
  beforeEach(() => {
    api.getExports.mockResolvedValue([
      { id: 'e1', files: ['activity', 'goals', 'weekly'], range_label: 'October', from_date: '2026-10-01', to_date: '2026-10-31', created_at: '2026-11-01T10:00:00Z', created_by_name: 'Omar' },
    ]);
  });

  it('lists recent exports with a download link', async () => {
    renderSection(<ExportSection />);
    expect(await screen.findByText('October · 3 files')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Download' })).toHaveAttribute('href', '/api/manage/exports/e1/download');
  });

  it('exports the checked files for the chosen range and starts the download', async () => {
    api.createExport.mockResolvedValue({ id: 'e2', files: ['goals'], range_label: 'This year', from_date: null, to_date: '2026-12-17', created_at: '2026-12-17T10:00:00Z', created_by_name: 'Omar' });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    renderSection(<ExportSection />);

    await userEvent.click(await screen.findByRole('checkbox', { name: /Activity log/ })); // off
    await userEvent.click(screen.getByRole('checkbox', { name: /Weekly summary/ })); // off
    await userEvent.click(screen.getByRole('radio', { name: 'This year' }));
    await userEvent.click(screen.getByRole('button', { name: 'Download 1 CSV' }));

    await waitFor(() => expect(api.createExport).toHaveBeenCalledWith({ files: ['goals'], range: 'year' }));
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
    click.mockRestore();
  });

  it('needs at least one file, and a valid custom range', async () => {
    renderSection(<ExportSection />);
    await screen.findByRole('button', { name: 'Download 3 CSVs' });
    for (const name of [/Activity log/, /Goals/, /Weekly summary/]) await userEvent.click(screen.getByRole('checkbox', { name }));
    expect(screen.getByRole('button', { name: 'Pick a file' })).toBeDisabled();

    await userEvent.click(screen.getByRole('checkbox', { name: /Challenges/ }));
    await userEvent.click(screen.getByRole('radio', { name: 'Custom' }));
    expect(screen.getByRole('button', { name: 'Download 1 CSV' })).toBeDisabled(); // no dates yet
  });
});

describe('InsightsSection when it cannot load', () => {
  it('shows an error', async () => {
    api.getInsights.mockImplementation(() => Promise.reject(new Error('boom')));
    renderSection(<InsightsSection />);
    expect(await screen.findByText(/could not load insights/i)).toBeInTheDocument();
  });
});
