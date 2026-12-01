import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Box, Button, DialogActions, DialogContent, DialogTitle, Switch, Typography } from '@mui/material';
import { User } from '../types';
import { useUpdatePreferences } from '../hooks/useUsers';
import { useCurrentGroup } from '../hooks/useGroups';
import { getVapidPublicKey, subscribeUser, unsubscribeUser } from '../api/push';
import { subscribeToPush, unsubscribeFromPush } from '../utils/pushNotifications';
import { COLORS } from '../theme/tokens';
import BottomSheet from './shared/BottomSheet';
import HourChoice from './manage/HourChoice';
import { formatHour } from './manage/format';

interface Props {
  open: boolean;
  onClose: () => void;
  user: User;
}

const pushSupported = () => 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window;

/**
 * My reminders: whether to get a daily reminder and at what time, kept apart from whether this
 * device can receive notifications at all (nudges, challenges and join requests need that too).
 */
export default function NotificationSettings({ open, onClose, user }: Props) {
  const update = useUpdatePreferences();
  const group = useCurrentGroup();
  const [deviceOn, setDeviceOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reminderOn = user.push_reminders_enabled;
  const hour = user.reminder_hour ?? 20;

  // Does this browser already have a push subscription?
  const checkDevice = useCallback(async () => {
    if (!pushSupported()) {
      setDeviceOn(false);
      return;
    }
    try {
      const reg = await navigator.serviceWorker.ready;
      setDeviceOn(Boolean(await reg.pushManager.getSubscription()));
    } catch {
      setDeviceOn(false);
    }
  }, []);

  useEffect(() => {
    if (open) void checkDevice();
  }, [open, checkDevice]);

  /** Asks permission and registers this device with the server. Returns whether it worked. */
  async function enableDevice(): Promise<boolean> {
    const reg = await navigator.serviceWorker?.ready;
    if (!reg) return false;
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      setError('Notification permission denied. Enable it in your browser or iOS Settings.');
      return false;
    }
    const subscription = await subscribeToPush(reg, await getVapidPublicKey());
    if (!subscription) return false;
    await subscribeUser(subscription);
    setDeviceOn(true);
    return true;
  }

  async function disableDevice(): Promise<void> {
    const reg = await navigator.serviceWorker?.ready;
    const subscription = await reg?.pushManager.getSubscription();
    if (reg && subscription) {
      await unsubscribeFromPush(reg);
      await unsubscribeUser(subscription.endpoint);
    }
    setDeviceOn(false);
  }

  async function guarded(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      console.error('[NotificationSettings] failed:', err);
      setError('Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  const toggleReminder = (checked: boolean) =>
    guarded(async () => {
      // A reminder needs a device to arrive on
      if (checked && pushSupported() && !deviceOn && !(await enableDevice())) return;
      await update.mutateAsync({ id: user.id, prefs: { push_reminders_enabled: checked } });
    });

  const changeHour = (next: number) =>
    guarded(async () => {
      await update.mutateAsync({ id: user.id, prefs: { reminder_hour: next } });
    });

  return (
    <BottomSheet open={open} onClose={onClose} maxWidth="xs" ariaLabel="My reminders">
      <DialogTitle sx={{ fontWeight: 600, fontSize: 20 }}>My reminders</DialogTitle>
      <DialogContent>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5, pt: 0.5 }}>
          {!pushSupported() && (
            <Alert severity="warning">Push notifications need this app added to your home screen on iOS.</Alert>
          )}

          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
            <Box sx={{ flex: 1 }}>
              <Typography id="daily-reminder-label" sx={{ fontSize: 15, fontWeight: 600 }}>Daily reminder</Typography>
              <Typography sx={{ fontSize: 13, color: COLORS.muted }}>
                {reminderOn ? `One reminder at ${formatHour(hour)} if you haven't closed out the day` : "You won't get a daily reminder"}
              </Typography>
            </Box>
            <Switch
              checked={reminderOn}
              onChange={(e) => void toggleReminder(e.target.checked)}
              disabled={busy || !pushSupported()}
              inputProps={{ role: 'switch', 'aria-labelledby': 'daily-reminder-label' }}
            />
          </Box>

          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            <Typography sx={{ fontSize: 13, fontWeight: 600 }}>Remind me at</Typography>
            <HourChoice value={hour} disabled={busy || !reminderOn} onChange={(h) => void changeHour(h)} />
          </Box>

          {group.data?.closeout_reminder_enabled && (
            <Typography sx={{ fontSize: 13, color: COLORS.muted }}>
              Your group also sends one more nudge at 9 PM if nothing is logged yet.
            </Typography>
          )}

          <Box sx={{ borderTop: `1px solid ${COLORS.divider}`, pt: 2, display: 'flex', alignItems: 'center', gap: 1.5 }}>
            <Box sx={{ flex: 1 }}>
              <Typography id="device-label" sx={{ fontSize: 15, fontWeight: 600 }}>Notifications on this device</Typography>
              <Typography sx={{ fontSize: 13, color: COLORS.muted }}>
                Also used for nudges, challenges and join requests
              </Typography>
            </Box>
            <Switch
              checked={deviceOn === true}
              onChange={(e) => void guarded(async () => { if (e.target.checked) await enableDevice(); else await disableDevice(); })}
              disabled={busy || !pushSupported() || deviceOn === null}
              inputProps={{ role: 'switch', 'aria-labelledby': 'device-label' }}
            />
          </Box>

          {error && <Alert severity="error" role="alert">{error}</Alert>}
        </Box>
      </DialogContent>
      <DialogActions sx={{ px: 2.5, pb: 2.5, pt: 1 }}>
        <Button onClick={onClose} disabled={busy}>
          Close
        </Button>
      </DialogActions>
    </BottomSheet>
  );
}
