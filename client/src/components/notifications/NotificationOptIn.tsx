import React, { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, ButtonBase, CircularProgress, Typography } from '@mui/material';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { GoalWithProgress } from '../../types';
import type { CreateProgressInput } from '../../api/progress';
import { useUpdateNotificationPreferences } from '../../hooks/useNotifications';
import { enableDevice, hasDeviceSubscription, needsHomeScreen, pushSupported } from '../../utils/pushDevice';
import { fmtValue } from '../../utils/frequency';
import { changeText } from '../../utils/readingChanges';
import { COLORS, EYEBROW_SX, FONTS } from '../../theme/tokens';
import BottomSheet from '../shared/BottomSheet';
import HourChoice from '../manage/HourChoice';
import { formatHour } from '../manage/format';
import { useToast } from '../Toast';

/** Set once the member says "Not now" (or "Got it"), so we never ask twice. */
export const OPT_IN_DISMISSED_KEY = 'goals.notifOptInDismissed';

function wasDismissed(): boolean {
  try {
    return localStorage.getItem(OPT_IN_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

function rememberDismissed(): void {
  try {
    localStorage.setItem(OPT_IN_DISMISSED_KEY, '1');
  } catch {
    // storage blocked: we may ask again next visit, which is fine
  }
}

/** What was just logged, read from the cached dashboard: "Logged 18 pages" and the goal's title. */
function describeLog(queryClient: QueryClient, { goal_id, value, change, logged_unit }: CreateProgressInput): { chip: string; goal: string | null } {
  for (const [, data] of queryClient.getQueriesData<{ goals?: GoalWithProgress[] }>({ queryKey: ['dashboard'] })) {
    const goal = data?.goals?.find((g) => g.id === goal_id);
    if (!goal) continue;
    const what = change !== undefined ? changeText(change, logged_unit ?? goal.unit) : `${fmtValue(value ?? 0)} ${goal.unit}`;
    return { chip: `Logged ${what}`.trim(), goal: goal.title || null };
  }
  return { chip: 'Logged', goal: null };
}

interface Asking {
  chip: string;
  goal: string | null;
  homeScreen: boolean;
}

/**
 * The "Want a check-in around this time?" sheet. It appears after a successful log on a device
 * that has no push subscription, unless the member said no before. On iPhone in Safari, where push
 * only works from the Home Screen, it explains that step instead.
 */
export default function NotificationOptIn({ delayMs = 700 }: { delayMs?: number }) {
  const queryClient = useQueryClient();
  const update = useUpdateNotificationPreferences();
  const { showToast } = useToast();
  const [asking, setAsking] = useState<Asking | null>(null);
  const [hour, setHour] = useState(() => new Date().getHours());
  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const checking = useRef(false);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = queryClient.getMutationCache().subscribe((event) => {
      if (event.type !== 'updated' || event.action.type !== 'success') return;
      const key = event.mutation.options.mutationKey;
      if (!key || key[0] !== 'progress' || key[1] !== 'create') return;
      if (checking.current || wasDismissed()) return;
      const variables = event.mutation.state.variables as CreateProgressInput | undefined;
      checking.current = true;
      void (async () => {
        try {
          const homeScreen = needsHomeScreen();
          if (!homeScreen) {
            if (!pushSupported() || Notification.permission === 'denied') return;
            if (await hasDeviceSubscription()) return;
          }
          const described = variables ? describeLog(queryClient, variables) : { chip: 'Logged', goal: null };
          // Let the log sheet finish closing before this one slides up
          timer = setTimeout(() => {
            setHour(new Date().getHours());
            setChanging(false);
            setError(null);
            setAsking({ ...described, homeScreen });
          }, delayMs);
        } finally {
          checking.current = false;
        }
      })();
    });
    return () => {
      unsubscribe();
      if (timer) clearTimeout(timer);
    };
  }, [queryClient, delayMs]);

  const dismiss = () => {
    rememberDismissed();
    setAsking(null);
  };

  const turnOn = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await enableDevice();
      if (!result.ok) {
        setError(
          result.reason === 'denied'
            ? 'Notification permission denied. Enable it in your browser or iOS Settings.'
            : 'Could not turn on notifications for this phone.',
        );
        return;
      }
      await update.mutateAsync({ reminder_hour: hour, push_reminders_enabled: true });
      setAsking(null);
      showToast({ message: `Check-ins on, around ${formatHour(hour)}`, severity: 'success' });
    } catch (err) {
      console.error('[NotificationOptIn] failed:', err);
      setError('Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  if (!asking) return null;

  return (
    <BottomSheet open onClose={dismiss} maxWidth="xs" ariaLabel="Turn on check-ins">
      <Box sx={{ px: 2.5, pt: { xs: 1, md: 3 }, pb: 3, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75, alignItems: 'flex-start' }}>
          <Box
            component="span"
            sx={{ display: 'inline-flex', alignItems: 'center', height: 26, px: 1.25, borderRadius: '13px', bgcolor: COLORS.successTint.bg, color: COLORS.successTint.fg, fontSize: 12, fontWeight: 700 }}
          >
            {asking.chip}
          </Box>
          <Typography component="h2" sx={{ fontFamily: FONTS.display, fontSize: 24, fontWeight: 600, letterSpacing: '-0.02em', lineHeight: 1.2 }}>
            {asking.homeScreen ? 'Get check-ins on your iPhone' : 'Want a check-in around this time?'}
          </Typography>
          <Typography sx={{ fontSize: 14, lineHeight: 1.45, color: COLORS.muted }}>
            {asking.homeScreen
              ? 'iPhone only delivers notifications to apps on your Home Screen. Add Goals first, then open it from there and turn check-ins on.'
              : "If you haven't logged by then, we'll send one short note with what keeps you on pace. Nothing if you've already logged."}
          </Typography>
        </Box>

        {asking.homeScreen ? (
          <Box component="ol" sx={{ m: 0, pl: 2.5, fontSize: 14, color: COLORS.ink, display: 'flex', flexDirection: 'column', gap: 0.5 }}>
            <li>Tap the Share button in Safari.</li>
            <li>Choose Add to Home Screen.</li>
            <li>Open Goals from your Home Screen.</li>
          </Box>
        ) : (
          <>
            <Box sx={{ border: `1px solid ${COLORS.border}`, borderRadius: '18px', px: 1.75, py: 1.5, bgcolor: COLORS.inputBg, display: 'flex', flexDirection: 'column', gap: '3px' }}>
              <Box component="span" sx={{ ...EYEBROW_SX, fontSize: 11 }}>
                Tomorrow, {formatHour(hour)}, if needed
              </Box>
              <Typography sx={{ fontSize: 14, fontWeight: 700 }}>{asking.goal ? `${asking.goal}: what keeps you on pace` : 'What keeps you on pace'}</Typography>
              <Typography sx={{ fontSize: 13 }}>One short note, only if you haven&apos;t logged yet.</Typography>
            </Box>

            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                <Typography sx={{ flex: 1, fontSize: 15, fontWeight: 600 }}>Time</Typography>
                <Box
                  component="span"
                  sx={{ height: 40, px: 1.75, display: 'inline-flex', alignItems: 'center', borderRadius: '12px', border: `2px solid ${COLORS.ink}`, fontSize: 14, fontWeight: 600 }}
                >
                  {formatHour(hour)}
                </Box>
                <ButtonBase
                  onClick={() => setChanging((v) => !v)}
                  aria-expanded={changing}
                  sx={{ height: 40, px: 1.75, borderRadius: '12px', border: `1px solid ${COLORS.control}`, fontSize: 14, fontWeight: 600 }}
                >
                  Change
                </ButtonBase>
              </Box>
              {changing && <HourChoice value={hour} onChange={setHour} ariaLabel="Check-in time" />}
            </Box>
          </>
        )}

        {error && <Alert severity="error" role="alert">{error}</Alert>}

        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
          {asking.homeScreen ? (
            <Button variant="contained" size="large" onClick={dismiss} sx={{ height: 52, borderRadius: '26px' }}>
              Got it
            </Button>
          ) : (
            <>
              <Button
                variant="contained"
                size="large"
                disabled={busy}
                onClick={() => void turnOn()}
                startIcon={busy ? <CircularProgress size={16} color="inherit" /> : undefined}
                sx={{ height: 52, borderRadius: '26px' }}
              >
                Turn on check-ins
              </Button>
              <Button onClick={dismiss} disabled={busy} sx={{ height: 44, color: COLORS.muted }}>
                Not now
              </Button>
            </>
          )}
        </Box>
      </Box>
    </BottomSheet>
  );
}
