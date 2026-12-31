import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { vi, describe, it, expect, beforeEach } from 'vitest';

const updateNotificationPreferences = vi.fn();
const createProgress = vi.fn();
const hasDeviceSubscription = vi.fn();
const enableDevice = vi.fn();
const showToast = vi.fn();
const device = vi.hoisted(() => ({ supported: true, needsHomeScreen: false }));

vi.mock('../../../api/notifications', () => ({
  getNotificationPreferences: vi.fn(),
  updateNotificationPreferences: (...a: unknown[]) => updateNotificationPreferences(...a),
  sendTestNotification: vi.fn(),
}));
vi.mock('../../../api/progress', () => ({
  getProgress: vi.fn(),
  createProgress: (...a: unknown[]) => createProgress(...a),
  updateProgress: vi.fn(),
  deleteProgress: vi.fn(),
}));
vi.mock('../../../utils/pushDevice', () => ({
  pushSupported: () => device.supported,
  needsHomeScreen: () => device.needsHomeScreen,
  hasDeviceSubscription: () => hasDeviceSubscription(),
  enableDevice: () => enableDevice(),
}));
vi.mock('../../Toast', () => ({ useToast: () => ({ showToast }) }));
vi.mock('../../shell/shell', () => ({ useIsDesktop: () => true }));

import type { GoalWithProgress } from '../../../types';
import { makeWeightGoal } from '../../../test/makeGoal';
import NotificationOptIn, { OPT_IN_DISMISSED_KEY } from '../NotificationOptIn';
import { useCreateProgress } from '../../../hooks/useProgress';

function LogButton() {
  const create = useCreateProgress();
  return (
    <>
      <button onClick={() => create.mutate({ goal_id: 'g1', value: 18, logged_for: '2026-12-06' })}>log it</button>
      <button onClick={() => create.mutate({ goal_id: 'g1', change: -500, logged_unit: 'calories', logged_for: '2026-12-06' })}>
        log a change
      </button>
    </>
  );
}

function renderApp(goals: GoalWithProgress[] = []) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(['dashboard'], { goals });
  return render(
    <QueryClientProvider client={client}>
      <LogButton />
      <NotificationOptIn delayMs={0} />
    </QueryClientProvider>,
  );
}

async function logOnce() {
  await userEvent.click(screen.getByRole('button', { name: 'log it' }));
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  device.supported = true;
  device.needsHomeScreen = false;
  createProgress.mockResolvedValue({});
  hasDeviceSubscription.mockResolvedValue(false);
  enableDevice.mockResolvedValue({ ok: true });
  updateNotificationPreferences.mockResolvedValue({});
  Object.defineProperty(window, 'Notification', { configurable: true, value: { permission: 'default' } });
});

describe('NotificationOptIn', () => {
  it('is not there until something is logged', () => {
    renderApp();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('asks after a log on a device with no push subscription', async () => {
    renderApp();
    await logOnce();
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('Want a check-in around this time?')).toBeInTheDocument();
  });

  it('says what was logged, a change included', async () => {
    renderApp([makeWeightGoal()]);
    await userEvent.click(screen.getByRole('button', { name: 'log a change' }));
    expect(await screen.findByText('Logged 500 calories down')).toBeInTheDocument();
  });

  it('stays quiet when this device already has a subscription', async () => {
    hasDeviceSubscription.mockResolvedValue(true);
    renderApp();
    await logOnce();
    await waitFor(() => expect(hasDeviceSubscription).toHaveBeenCalled());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('stays quiet when notifications are blocked in the browser', async () => {
    Object.defineProperty(window, 'Notification', { configurable: true, value: { permission: 'denied' } });
    renderApp();
    await logOnce();
    await waitFor(() => expect(createProgress).toHaveBeenCalled());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('stays quiet when push is not available at all', async () => {
    device.supported = false;
    renderApp();
    await logOnce();
    await waitFor(() => expect(createProgress).toHaveBeenCalled());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('turns on check-ins at the current hour and subscribes this device', async () => {
    renderApp();
    await logOnce();
    await userEvent.click(await screen.findByRole('button', { name: 'Turn on check-ins' }));
    await waitFor(() =>
      expect(updateNotificationPreferences).toHaveBeenCalledWith({ reminder_hour: new Date().getHours(), push_reminders_enabled: true }),
    );
    expect(enableDevice).toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(showToast).toHaveBeenCalled();
  });

  it('lets the member pick another time', async () => {
    renderApp();
    await logOnce();
    await userEvent.click(await screen.findByRole('button', { name: 'Change' }));
    await userEvent.click(screen.getByRole('button', { name: '7 AM' }));
    await userEvent.click(screen.getByRole('button', { name: 'Turn on check-ins' }));
    await waitFor(() => expect(updateNotificationPreferences).toHaveBeenCalledWith({ reminder_hour: 7, push_reminders_enabled: true }));
  });

  it('changes nothing when the permission is denied', async () => {
    enableDevice.mockResolvedValue({ ok: false, reason: 'denied' });
    renderApp();
    await logOnce();
    await userEvent.click(await screen.findByRole('button', { name: 'Turn on check-ins' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/permission/i);
    expect(updateNotificationPreferences).not.toHaveBeenCalled();
  });

  it('remembers Not now and never asks again', async () => {
    const view = renderApp();
    await logOnce();
    await userEvent.click(await screen.findByRole('button', { name: 'Not now' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(localStorage.getItem(OPT_IN_DISMISSED_KEY)).toBe('1');
    expect(updateNotificationPreferences).not.toHaveBeenCalled();

    hasDeviceSubscription.mockClear();
    await logOnce();
    await waitFor(() => expect(createProgress).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    view.unmount();
  });

  it('does not ask once dismissed on an earlier visit', async () => {
    localStorage.setItem(OPT_IN_DISMISSED_KEY, '1');
    renderApp();
    await logOnce();
    await waitFor(() => expect(createProgress).toHaveBeenCalled());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('works when localStorage throws', async () => {
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    renderApp();
    await logOnce();
    await userEvent.click(await screen.findByRole('button', { name: 'Not now' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    getItem.mockRestore();
    setItem.mockRestore();
  });

  it('on iPhone in Safari, shows how to add Goals to the Home Screen instead of subscribing', async () => {
    device.supported = false;
    device.needsHomeScreen = true;
    renderApp();
    await logOnce();
    expect(await screen.findByText(/Add to Home Screen/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Turn on check-ins' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Got it' }));
    expect(enableDevice).not.toHaveBeenCalled();
    expect(updateNotificationPreferences).not.toHaveBeenCalled();
  });
});
