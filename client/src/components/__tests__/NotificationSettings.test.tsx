import React from 'react';
import { render, screen, waitFor, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import type { NotificationPreferences } from '../../api/notifications';

const getNotificationPreferences = vi.fn();
const updateNotificationPreferences = vi.fn();
const sendTestNotification = vi.fn();
const hasDeviceSubscription = vi.fn();
const enableDevice = vi.fn();
const disableDevice = vi.fn();
const showToast = vi.fn();
const support = vi.hoisted(() => ({ supported: true, needsHomeScreen: false }));

vi.mock('../../api/notifications', () => ({
  getNotificationPreferences: () => getNotificationPreferences(),
  updateNotificationPreferences: (...a: unknown[]) => updateNotificationPreferences(...a),
  sendTestNotification: () => sendTestNotification(),
}));
vi.mock('../../utils/pushDevice', () => ({
  pushSupported: () => support.supported,
  needsHomeScreen: () => support.needsHomeScreen,
  hasDeviceSubscription: () => hasDeviceSubscription(),
  enableDevice: () => enableDevice(),
  disableDevice: () => disableDevice(),
}));
vi.mock('../Toast', () => ({ useToast: () => ({ showToast }) }));
vi.mock('../shell/shell', () => ({ useIsDesktop: () => true }));

import NotificationSettings from '../NotificationSettings';

const PREFS: NotificationPreferences = {
  push_reminders_enabled: true,
  reminder_hour: 20,
  smart_timing: true,
  usual_log_hour: 20,
  timezone: 'America/New_York',
  quiet_start: 22,
  quiet_end: 7,
  daily_cap: 2,
  channels: {
    pace: { push: true, email: false },
    streak: { push: true, email: false },
    milestone: { push: true, email: false },
    family: { push: true, email: false },
    planning: { push: true, email: true },
    recap: { push: false, email: true },
    welcome_back: { push: true, email: true },
    group: { push: true, email: false },
  },
};

function renderSheet() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <NotificationSettings open onClose={() => {}} />
    </QueryClientProvider>,
  );
}

/** The server answers a PATCH with the whole merged preferences */
function patchReturns(change: Partial<NotificationPreferences>) {
  updateNotificationPreferences.mockResolvedValue({ ...PREFS, ...change });
}

beforeEach(() => {
  vi.clearAllMocks();
  support.supported = true;
  support.needsHomeScreen = false;
  getNotificationPreferences.mockResolvedValue(PREFS);
  hasDeviceSubscription.mockResolvedValue(true);
  enableDevice.mockResolvedValue({ ok: true });
  disableDevice.mockResolvedValue(undefined);
  sendTestNotification.mockResolvedValue('sent');
  patchReturns({});
});

describe('NotificationSettings', () => {
  it('shows the learned hour and hides the fixed-hour picker while smart timing is on', async () => {
    renderSheet();
    expect(await screen.findByText(/You usually log around/)).toHaveTextContent('8 PM');
    expect(screen.queryByRole('group', { name: 'Check-in time' })).not.toBeInTheDocument();
  });

  it('asks for a fixed hour once smart timing is off', async () => {
    getNotificationPreferences.mockResolvedValue({ ...PREFS, smart_timing: false });
    patchReturns({ smart_timing: false, reminder_hour: 7 });
    renderSheet();
    const group = await screen.findByRole('group', { name: 'Check-in time' });
    await userEvent.click(within(group).getByRole('button', { name: '7 AM' }));
    await waitFor(() => expect(updateNotificationPreferences).toHaveBeenCalledWith({ reminder_hour: 7 }));
  });

  it('turns smart timing off', async () => {
    renderSheet();
    await userEvent.click(await screen.findByRole('switch', { name: 'Smart timing' }));
    await waitFor(() => expect(updateNotificationPreferences).toHaveBeenCalledWith({ smart_timing: false }));
  });

  it('edits quiet hours', async () => {
    renderSheet();
    await userEvent.click(await screen.findByRole('button', { name: /10 PM – 7 AM/ }));
    fireEvent.change(screen.getByLabelText('Quiet hours start'), { target: { value: '23' } });
    await waitFor(() => expect(updateNotificationPreferences).toHaveBeenCalledWith({ quiet_start: 23 }));
    fireEvent.change(screen.getByLabelText('Quiet hours end'), { target: { value: '6' } });
    await waitFor(() => expect(updateNotificationPreferences).toHaveBeenCalledWith({ quiet_end: 6 }));
  });

  it('sets the most per day', async () => {
    renderSheet();
    const one = await screen.findByRole('tab', { name: '1' });
    expect(screen.getByRole('tab', { name: '2' })).toHaveAttribute('aria-selected', 'true');
    await userEvent.click(one);
    await waitFor(() => expect(updateNotificationPreferences).toHaveBeenCalledWith({ daily_cap: 1 }));
  });

  it('lists the seven categories, not group events, and flips a channel', async () => {
    renderSheet();
    const list = await screen.findByRole('list', { name: 'What to send, and where' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(7);
    expect(within(list).queryByText(/group/i)).not.toBeInTheDocument();
    const planning = within(list).getByText('Goal planning').closest('li') as HTMLElement;
    expect(within(planning).getByRole('button', { name: 'Push' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(within(planning).getByRole('button', { name: 'Email' }));
    await waitFor(() => expect(updateNotificationPreferences).toHaveBeenCalledWith({ channels: { planning: { email: false } } }));
  });

  it.each([
    ['Pace check-ins', ['Push']],
    ['Streak at risk', ['Push']],
    ['Milestones', ['Push']],
    ['Family activity', ['Push']],
    ['Goal planning', ['Push', 'Email']],
    ['Weekly recap', ['Email']],
    ['Welcome back', ['Push', 'Email']],
  ])('%s offers only the channels that send something', async (name, channels) => {
    renderSheet();
    const list = await screen.findByRole('list', { name: 'What to send, and where' });
    const row = within(list).getByText(name).closest('li') as HTMLElement;
    const buttons = within(row).getAllByRole('button');
    expect(buttons.map((b) => b.textContent)).toEqual(channels);
    // Each channel keeps its own column, so a lone Email does not slide under Push
    buttons.forEach((b) => expect(b).toHaveStyle({ gridColumn: b.textContent === 'Push' ? '2' : '3' }));
  });

  it('pauses reminders without unsubscribing the device', async () => {
    renderSheet();
    await userEvent.click(await screen.findByRole('switch', { name: 'Reminders' }));
    await waitFor(() => expect(updateNotificationPreferences).toHaveBeenCalledWith({ push_reminders_enabled: false }));
    expect(disableDevice).not.toHaveBeenCalled();
  });

  it('turning reminders on registers this phone first when it has no subscription', async () => {
    hasDeviceSubscription.mockResolvedValue(false);
    getNotificationPreferences.mockResolvedValue({ ...PREFS, push_reminders_enabled: false });
    renderSheet();
    await userEvent.click(await screen.findByRole('switch', { name: 'Reminders' }));
    await waitFor(() => expect(updateNotificationPreferences).toHaveBeenCalledWith({ push_reminders_enabled: true }));
    expect(enableDevice).toHaveBeenCalled();
  });

  it('does not turn reminders on when the permission is denied', async () => {
    hasDeviceSubscription.mockResolvedValue(false);
    enableDevice.mockResolvedValue({ ok: false, reason: 'denied' });
    getNotificationPreferences.mockResolvedValue({ ...PREFS, push_reminders_enabled: false });
    renderSheet();
    await userEvent.click(await screen.findByRole('switch', { name: 'Reminders' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/permission denied/i);
    expect(updateNotificationPreferences).not.toHaveBeenCalled();
  });

  it('the This phone switch unsubscribes the device and leaves the preferences alone', async () => {
    renderSheet();
    const phone = await screen.findByRole('switch', { name: 'This phone' });
    await waitFor(() => expect(phone).toBeChecked());
    await userEvent.click(phone);
    await waitFor(() => expect(disableDevice).toHaveBeenCalled());
    expect(updateNotificationPreferences).not.toHaveBeenCalled();
  });

  it('sends a test and says what happened', async () => {
    renderSheet();
    const button = await screen.findByRole('button', { name: 'Send a test' });
    await waitFor(() => expect(button).toBeEnabled());
    await userEvent.click(button);
    await waitFor(() => expect(sendTestNotification).toHaveBeenCalled());
    await waitFor(() => expect(showToast).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringMatching(/test/i) })));
  });

  it('disables the test while this phone is off', async () => {
    hasDeviceSubscription.mockResolvedValue(false);
    renderSheet();
    expect(await screen.findByRole('button', { name: 'Send a test' })).toBeDisabled();
  });

  it('shows the time zone and lets the member change it', async () => {
    renderSheet();
    expect(await screen.findByText(/America\/New_York/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Change time zone' }));
    fireEvent.change(screen.getByLabelText('Time zone'), { target: { value: 'Europe/London' } });
    await waitFor(() => expect(updateNotificationPreferences).toHaveBeenCalledWith({ timezone: 'Europe/London' }));
  });

  it('explains the Home Screen step on an iPhone in Safari', async () => {
    support.supported = false;
    support.needsHomeScreen = true;
    renderSheet();
    expect(await screen.findByText(/Home Screen/)).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'This phone' })).toBeDisabled();
  });

  it('says so when the settings cannot load', async () => {
    getNotificationPreferences.mockRejectedValue(new Error('boom'));
    renderSheet();
    expect(await screen.findByText(/Could not load your notification settings/)).toBeInTheDocument();
  });
});
