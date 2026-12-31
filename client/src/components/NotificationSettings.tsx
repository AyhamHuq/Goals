import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Box, Button, ButtonBase, CircularProgress, DialogActions, DialogContent, DialogTitle, Switch, TextField, Typography } from '@mui/material';
import { useNotificationPreferences, useSendTestNotification, useUpdateNotificationPreferences } from '../hooks/useNotifications';
import type { DeliveryOutcome, NotificationPreferencesPatch, UserCategory } from '../api/notifications';
import { disableDevice, enableDevice, hasDeviceSubscription, needsHomeScreen, pushSupported } from '../utils/pushDevice';
import { CARD_SX, COLORS, SECTION_LABEL_SX } from '../theme/tokens';
import BottomSheet from './shared/BottomSheet';
import { SegmentedControl } from './shared/ui';
import QuietHoursField from './shared/QuietHoursField';
import { useToast } from './Toast';
import HourChoice from './manage/HourChoice';
import { formatHour } from './manage/format';

interface Props {
  open: boolean;
  onClose: () => void;
}

type Channel = 'push' | 'email';

/**
 * The rows of "What to send, and where". Group events (join requests, challenges) are always on and not listed.
 * `channels` are the ones the server really sends on: see the "Sent by" column under Categories in ARCHITECTURE.md.
 */
const ROWS: Array<{ category: UserCategory; name: string; hint: string; channels: Channel[] }> = [
  { category: 'pace', name: 'Pace check-ins', hint: 'When a goal slips behind', channels: ['push'] },
  { category: 'streak', name: 'Streak at risk', hint: 'Once, before your day closes', channels: ['push'] },
  { category: 'milestone', name: 'Milestones', hint: 'Halfway, 80%, done', channels: ['push'] },
  { category: 'family', name: 'Family activity', hint: 'Cheers and who finished today', channels: ['push'] },
  { category: 'planning', name: 'Goal planning', hint: 'New month and early finishes', channels: ['push', 'email'] },
  { category: 'recap', name: 'Weekly recap', hint: 'Sundays, 6 PM', channels: ['email'] },
  { category: 'welcome_back', name: 'Welcome back', hint: 'After a few quiet days', channels: ['push', 'email'] },
];

/** Each channel has its own grid column, so the buttons line up down the list even where a row has only one. */
const CHANNEL_BUTTON: Record<Channel, { label: string; column: number }> = {
  push: { label: 'Push', column: 2 },
  email: { label: 'Email', column: 3 },
};

const TEST_RESULT: Record<DeliveryOutcome, { message: string; severity: 'success' | 'info' | 'error' }> = {
  sent: { message: 'Test notification sent', severity: 'success' },
  queued: { message: 'Quiet hours are on, so the test will arrive when they end', severity: 'info' },
  skipped_pref: { message: 'Reminders are paused, so no test was sent', severity: 'info' },
  skipped_cap: { message: "You're at today's limit, so no test was sent", severity: 'info' },
  duplicate: { message: 'A test was just sent', severity: 'info' },
  no_target: { message: 'This phone is not registered for notifications', severity: 'error' },
  failed: { message: 'The test could not be delivered', severity: 'error' },
};

const SUB_LABEL_SX = { fontSize: 12, color: COLORS.muted } as const;
const DIVIDED_SX = { display: 'flex', alignItems: 'center', gap: 1.5, pt: 1.5, borderTop: `1px solid ${COLORS.divider}` } as const;

function timeZones(current: string | null): string[] {
  let zones: string[] = [];
  try {
    zones = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.('timeZone') ?? [];
  } catch {
    zones = [];
  }
  return current && !zones.includes(current) ? [current, ...zones] : zones;
}

function browserTimeZone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
}

/** A small Push / Email on-off pill for one row of the grid. */
function ChannelButton({ channel, on, onClick }: { channel: Channel; on: boolean; onClick: () => void }) {
  const { label, column } = CHANNEL_BUTTON[channel];
  return (
    <ButtonBase
      aria-pressed={on}
      onClick={onClick}
      sx={{
        gridColumn: column,
        height: 32,
        px: 1.25,
        borderRadius: '10px',
        border: `1px solid ${on ? COLORS.ink : COLORS.control}`,
        bgcolor: on ? COLORS.ink : COLORS.surface,
        color: on ? '#FFFFFF' : COLORS.muted,
        fontSize: 12,
        fontWeight: 600,
        '&.Mui-focusVisible': { outline: `2px solid ${COLORS.ink}`, outlineOffset: 2 },
      }}
    >
      {label}
    </ButtonBase>
  );
}

/**
 * My notifications: when check-ins arrive, quiet hours, the daily limit, what to send and where,
 * and this phone. Turning reminders off only pauses them: it never unsubscribes the device, which
 * nudges, challenges and join requests still need.
 */
export default function NotificationSettings({ open, onClose }: Props) {
  const prefsQuery = useNotificationPreferences(open);
  const update = useUpdateNotificationPreferences();
  const sendTest = useSendTestNotification();
  const { showToast } = useToast();
  const [deviceOn, setDeviceOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editingZone, setEditingZone] = useState(false);

  const prefs = prefsQuery.data;
  const supported = pushSupported();
  const homeScreenNeeded = needsHomeScreen();

  const checkDevice = useCallback(async () => {
    setDeviceOn(await hasDeviceSubscription());
  }, []);

  useEffect(() => {
    if (open) void checkDevice();
  }, [open, checkDevice]);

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

  const save = (patch: NotificationPreferencesPatch) =>
    guarded(async () => {
      await update.mutateAsync(patch);
    });

  /** Registers this phone; false (with the reason shown) when it could not be done. */
  async function registerDevice(): Promise<boolean> {
    const result = await enableDevice();
    if (result.ok) {
      setDeviceOn(true);
      return true;
    }
    if (result.reason === 'denied') setError('Notification permission denied. Enable it in your browser or iOS Settings.');
    else setError('Could not turn on notifications for this phone.');
    return false;
  }

  const toggleReminders = (checked: boolean) =>
    guarded(async () => {
      // A reminder needs a device to arrive on
      if (checked && supported && !deviceOn && !(await registerDevice())) return;
      await update.mutateAsync({ push_reminders_enabled: checked });
    });

  const toggleDevice = (checked: boolean) =>
    guarded(async () => {
      if (checked) {
        await registerDevice();
      } else {
        await disableDevice();
        setDeviceOn(false);
      }
    });

  const runTest = async () => {
    try {
      const outcome = await sendTest.mutateAsync();
      showToast(TEST_RESULT[outcome] ?? TEST_RESULT.failed);
    } catch {
      showToast({ message: 'Could not send a test notification', severity: 'error' });
    }
  };

  const flip = (category: UserCategory, channel: Channel) => {
    if (!prefs) return;
    void save({ channels: { [category]: { [channel]: !prefs.channels[category][channel] } } });
  };

  const body = () => {
    if (prefsQuery.isLoading) {
      return (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
          <CircularProgress />
        </Box>
      );
    }
    if (prefsQuery.isError || !prefs) {
      return <Alert severity="error">Could not load your notification settings. Please try again.</Alert>;
    }

    const remindersOn = prefs.push_reminders_enabled;
    const controlsOff = busy || !remindersOn;
    const zone = prefs.timezone ?? browserTimeZone();
    const deviceZone = browserTimeZone();

    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.25, pt: 0.5 }}>
        {homeScreenNeeded ? (
          <Alert severity="info">On iPhone, notifications need Goals on your Home Screen. Tap Share, then Add to Home Screen, and open it from there.</Alert>
        ) : (
          !supported && <Alert severity="warning">This browser can't receive push notifications.</Alert>
        )}

        <Box component="section" aria-label="Timing" sx={{ ...CARD_SX, borderRadius: '18px', p: 1.75, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
          <Box data-tour="reminders" sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
            <Box sx={{ flex: 1 }}>
              <Typography id="reminders-label" sx={{ fontSize: 15, fontWeight: 600 }}>Reminders</Typography>
              <Typography sx={SUB_LABEL_SX}>
                {remindersOn ? 'Check-ins and nudges to log' : 'Paused. This phone still gets cheers, challenges and join requests'}
              </Typography>
            </Box>
            <Switch
              checked={remindersOn}
              onChange={(e) => void toggleReminders(e.target.checked)}
              disabled={busy || homeScreenNeeded || !supported}
              inputProps={{ role: 'switch', 'aria-labelledby': 'reminders-label' }}
            />
          </Box>

          <Box data-tour="smart-timing" sx={DIVIDED_SX}>
            <Box sx={{ flex: 1 }}>
              <Typography id="smart-label" sx={{ fontSize: 15, fontWeight: 600 }}>Smart timing</Typography>
              <Typography sx={SUB_LABEL_SX}>
                {prefs.usual_log_hour !== null ? (
                  <>
                    You usually log around <b style={{ color: COLORS.ink }}>{formatHour(prefs.usual_log_hour)}</b>. We&apos;ll check in then if you haven&apos;t.
                  </>
                ) : (
                  `We'll learn when you usually log and check in then. Until then, ${formatHour(prefs.reminder_hour)}.`
                )}
              </Typography>
            </Box>
            <Switch
              checked={prefs.smart_timing}
              onChange={(e) => void save({ smart_timing: e.target.checked })}
              disabled={controlsOff}
              inputProps={{ role: 'switch', 'aria-labelledby': 'smart-label' }}
            />
          </Box>

          {!prefs.smart_timing && (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
              <Typography sx={{ fontSize: 13, fontWeight: 600 }}>Check in at</Typography>
              <HourChoice
                value={prefs.reminder_hour}
                disabled={controlsOff}
                onChange={(hour) => void save({ reminder_hour: hour })}
                ariaLabel="Check-in time"
              />
            </Box>
          )}

          <Box sx={DIVIDED_SX}>
            <Box sx={{ flex: 1 }}>
              <QuietHoursField
                start={prefs.quiet_start}
                end={prefs.quiet_end}
                hint="Anything due waits until they end"
                disabled={busy}
                onChangeStart={(hour) => void save({ quiet_start: hour })}
                onChangeEnd={(hour) => void save({ quiet_end: hour })}
              />
            </Box>
          </Box>

          <Box data-tour="most-per-day" sx={DIVIDED_SX}>
            <Typography sx={{ flex: 1, fontSize: 15, fontWeight: 600 }}>Most per day</Typography>
            <SegmentedControl
              ariaLabel="Most per day"
              size="small"
              options={[
                { value: '1', label: '1' },
                { value: '2', label: '2' },
                { value: '3', label: '3' },
              ]}
              value={String(prefs.daily_cap)}
              onChange={(v) => {
                if (!busy) void save({ daily_cap: Number(v) });
              }}
            />
          </Box>

          <Box sx={DIVIDED_SX}>
            <Typography sx={{ flex: 1, fontSize: 13, color: COLORS.muted }}>
              Time zone: <span style={{ color: COLORS.ink, fontWeight: 600 }}>{zone ?? 'not set'}</span>
            </Typography>
            <Button size="small" aria-label="Change time zone" onClick={() => setEditingZone((v) => !v)}>
              Change
            </Button>
          </Box>
          {editingZone && (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
              <TextField
                select
                size="small"
                label="Time zone"
                value={zone ?? ''}
                disabled={busy}
                onChange={(e) => void save({ timezone: e.target.value })}
                SelectProps={{ native: true }}
              >
                {timeZones(zone).map((z) => (
                  <option key={z} value={z}>
                    {z}
                  </option>
                ))}
              </TextField>
              {deviceZone && deviceZone !== zone && (
                <Button size="small" sx={{ alignSelf: 'flex-start' }} disabled={busy} onClick={() => void save({ timezone: deviceZone })}>
                  Use this phone&apos;s ({deviceZone})
                </Button>
              )}
            </Box>
          )}
        </Box>

        <Box component="section" aria-label="What to send" data-tour="what-to-send" sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
          <Typography component="h2" sx={{ ...SECTION_LABEL_SX, mx: 0.5 }}>What to send, and where</Typography>
          <Box component="ul" aria-label="What to send, and where" sx={{ ...CARD_SX, borderRadius: '18px', listStyle: 'none', m: 0, p: 0, '& > li + li': { borderTop: `1px solid ${COLORS.divider}` } }}>
            {ROWS.map((row) => {
              const saved = prefs.channels[row.category];
              return (
                <Box key={row.category} component="li" sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 56px 56px', alignItems: 'center', columnGap: 1.25, px: 1.75, py: 1.5 }}>
                  <Box sx={{ gridColumn: 1 }}>
                    <Typography sx={{ fontSize: 15, fontWeight: 600 }}>{row.name}</Typography>
                    <Typography sx={SUB_LABEL_SX}>{row.hint}</Typography>
                  </Box>
                  {row.channels.map((channel) => (
                    <ChannelButton key={channel} channel={channel} on={saved[channel]} onClick={() => flip(row.category, channel)} />
                  ))}
                </Box>
              );
            })}
          </Box>
        </Box>

        <Box component="section" aria-label="This phone" data-tour="this-phone" sx={{ ...CARD_SX, borderRadius: '18px', p: 1.75, display: 'flex', alignItems: 'center', gap: 1.5 }}>
          <Box sx={{ flex: 1 }}>
            <Typography id="device-label" sx={{ fontSize: 15, fontWeight: 600 }}>This phone</Typography>
            <Typography sx={{ ...SUB_LABEL_SX, color: deviceOn ? COLORS.pace.on : COLORS.muted }}>
              {deviceOn ? 'Notifications on' : 'Off on this phone'}
            </Typography>
          </Box>
          <Button variant="outlined" size="small" disabled={!deviceOn || sendTest.isPending} onClick={() => void runTest()}>
            Send a test
          </Button>
          <Switch
            checked={deviceOn === true}
            onChange={(e) => void toggleDevice(e.target.checked)}
            disabled={busy || !supported || deviceOn === null}
            inputProps={{ role: 'switch', 'aria-labelledby': 'device-label' }}
          />
        </Box>

        {error && <Alert severity="error" role="alert">{error}</Alert>}
      </Box>
    );
  };

  return (
    <BottomSheet open={open} onClose={onClose} maxWidth="xs" tour="notification-settings" ariaLabel="My notifications">
      <DialogTitle sx={{ fontWeight: 600, fontSize: 20 }}>My notifications</DialogTitle>
      <DialogContent>{body()}</DialogContent>
      <DialogActions sx={{ px: 2.5, pb: 2.5, pt: 1 }}>
        <Button onClick={onClose} disabled={busy}>
          Close
        </Button>
      </DialogActions>
    </BottomSheet>
  );
}
