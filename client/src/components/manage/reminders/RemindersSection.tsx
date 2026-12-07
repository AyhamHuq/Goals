import React, { useState } from 'react';
import { Alert, Box, Button, CircularProgress, Switch, Typography } from '@mui/material';
import { useUserContext } from '../../../context/UserContext';
import { useToast } from '../../Toast';
import { useManageMembers, useManageSettings, useNotificationStats, useNudgeMember, useUpdateManageSettings } from '../../../hooks/useManage';
import type { ManageMember, ManageSettings, ManageSettingsChange } from '../../../api/manage';
import { CARD_SX, COLORS, FONTS, SECTION_LABEL_SX } from '../../../theme/tokens';
import { InitialAvatar } from '../../shared/ui';
import QuietHoursField from '../../shared/QuietHoursField';
import { useIsDesktop } from '../../shell/shell';
import { errorMessage, nudgeFailureMessage } from '../errorMessage';
import { formatHour, plural } from '../format';
import HourChoice from '../HourChoice';

/** Saves one setting and shows the server's refusal, if any. */
function useSaveSetting() {
  const update = useUpdateManageSettings();
  const [error, setError] = useState<string | null>(null);
  const save = async (change: ManageSettingsChange) => {
    setError(null);
    try {
      await update.mutateAsync(change);
    } catch (err) {
      setError(errorMessage(err, 'Could not save that setting.'));
    }
  };
  return { save, saving: update.isPending, error };
}

function SwitchRow({
  id,
  name,
  hint,
  checked,
  disabled,
  onChange,
}: {
  id: string;
  name: string;
  hint: string;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
      <Box sx={{ flex: 1 }}>
        <Typography id={id} sx={{ fontSize: 15, fontWeight: 600 }}>{name}</Typography>
        <Typography sx={{ fontSize: 13, color: COLORS.muted }}>{hint}</Typography>
      </Box>
      <Switch
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        inputProps={{ role: 'switch', 'aria-labelledby': id }}
      />
    </Box>
  );
}

function cardSx(desktop: boolean) {
  return { ...CARD_SX, borderRadius: desktop ? '22px' : '18px', p: desktop ? 2.5 : 1.75, display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 } as const;
}

/** Check-ins sent in the last 7 days, and how many led to a log within 2 hours. */
function Stats({ desktop }: { desktop: boolean }) {
  const stats = useNotificationStats();
  // The numbers are a nicety: without them the rest of the page still works
  if (!stats.data) return null;
  const { checkins_sent_7d: sent, led_to_log_2h_pct: pct } = stats.data;
  const figure = { fontFamily: FONTS.display, fontSize: 26, fontWeight: 600 } as const;
  return (
    <Box component="section" aria-label="Last 7 days" sx={{ ...cardSx(desktop), display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.5 }}>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
        <Typography sx={figure}>{sent}</Typography>
        <Typography sx={{ fontSize: 12, color: COLORS.muted }}>check-ins sent, last 7 days</Typography>
      </Box>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
        <Typography sx={{ ...figure, color: pct === null ? COLORS.muted : COLORS.pace.on }}>{pct === null ? '–' : `${pct}%`}</Typography>
        <Typography sx={{ fontSize: 12, color: COLORS.muted }}>led to a log within 2 hours</Typography>
      </Box>
    </Box>
  );
}

function Defaults({ settings, desktop }: { settings: ManageSettings; desktop: boolean }) {
  const { save, saving, error } = useSaveSetting();
  const sectionLabel = desktop ? { fontSize: 18, fontWeight: 600 } : { ...SECTION_LABEL_SX, mx: 0.5 };

  return (
    <>
      <Box component="section" aria-label="Defaults for new members" sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        <Typography component="h2" sx={sectionLabel}>Defaults for new members</Typography>
        <Box sx={cardSx(desktop)}>
          <SwitchRow
            id="default-reminder-label"
            name="Daily reminder for new members"
            hint="Members can change their own time"
            checked={settings.reminder_default_enabled}
            disabled={saving}
            onChange={(checked) => void save({ reminder_default_enabled: checked })}
          />
          <HourChoice
            value={settings.reminder_default_hour}
            disabled={!settings.reminder_default_enabled || saving}
            onChange={(hour) => void save({ reminder_default_hour: hour })}
            ariaLabel="Default reminder time"
          />
          <Box sx={{ pt: 2, borderTop: `1px solid ${COLORS.divider}` }}>
            <SwitchRow
              id="default-smart-label"
              name="Smart timing"
              hint={`${formatHour(settings.reminder_default_hour)} until we learn each person's time`}
              checked={settings.default_smart_timing}
              disabled={saving}
              onChange={(checked) => void save({ default_smart_timing: checked })}
            />
          </Box>
          <Box sx={{ pt: 2, borderTop: `1px solid ${COLORS.divider}` }}>
            <QuietHoursField
              start={settings.default_quiet_start}
              end={settings.default_quiet_end}
              disabled={saving}
              onChangeStart={(hour) => void save({ default_quiet_start: hour })}
              onChangeEnd={(hour) => void save({ default_quiet_end: hour })}
            />
          </Box>
        </Box>
      </Box>

      <Box component="section" aria-label="For the whole group" sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        <Typography component="h2" sx={sectionLabel}>For the whole group</Typography>
        <Box sx={cardSx(desktop)}>
          <SwitchRow
            id="share-finishes-label"
            name="Share finishes with the group"
            hint="A note when someone completes a goal"
            checked={settings.share_finishes_enabled}
            disabled={saving}
            onChange={(checked) => void save({ share_finishes_enabled: checked })}
          />
          <Box sx={{ pt: 2, borderTop: `1px solid ${COLORS.divider}` }}>
            <SwitchRow
              id="weekly-recap-label"
              name="Weekly recap email"
              hint="Sundays, 6 PM, with family highlights"
              checked={settings.weekly_recap_enabled}
              disabled={saving}
              onChange={(checked) => void save({ weekly_recap_enabled: checked })}
            />
          </Box>
          <Box sx={{ pt: 2, borderTop: `1px solid ${COLORS.divider}` }}>
            <SwitchRow
              id="closeout-label"
              name="Remind before a day closes"
              hint={`One nudge if nothing's logged by ${formatHour(settings.closeout_hour)}`}
              checked={settings.closeout_reminder_enabled}
              disabled={saving}
              onChange={(checked) => void save({ closeout_reminder_enabled: checked })}
            />
          </Box>
        </Box>
      </Box>

      <Typography sx={{ mx: 0.5, fontSize: 12, lineHeight: 1.45, color: COLORS.muted }}>
        Members can change everything except the group switches in My notifications. Nudges you send count toward their daily limit.
      </Typography>
      {error && <Alert severity="error" role="alert">{error}</Alert>}
    </>
  );
}

function lastLogged(m: ManageMember): string {
  if (!m.last_logged_on) return 'Never';
  if (m.days_since_log === 0) return 'Today';
  if (m.days_since_log === 1) return 'Yesterday';
  return `${plural(m.days_since_log, 'day')} ago`;
}

function NudgeButton({ member, label }: { member: ManageMember; label: string }) {
  const nudge = useNudgeMember();
  const { showToast } = useToast();
  const sent = member.nudged_today || nudge.isSuccess;
  return (
    <Button
      variant="outlined"
      size="small"
      disabled={sent || nudge.isPending}
      onClick={async () => {
        try {
          await nudge.mutateAsync(member.id);
          showToast({ message: `Nudged ${member.display_name}` });
        } catch (err) {
          showToast({ severity: 'error', message: nudgeFailureMessage(member.display_name, err) });
        }
      }}
    >
      {sent ? 'Nudged' : label}
    </Button>
  );
}

/** Manage group → Reminders: how check-ins are doing, the group's defaults and switches, and who has reminders on. */
export default function RemindersSection() {
  const meId = useUserContext().selectedUser?.id;
  const desktop = useIsDesktop();
  const settings = useManageSettings();
  const members = useManageMembers();

  if (settings.isLoading || members.isLoading) {
    return <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}><CircularProgress /></Box>;
  }
  if (settings.isError || members.isError || !settings.data || !members.data) {
    return <Alert severity="error">Could not load reminders. Please try again.</Alert>;
  }

  const list = members.data.members;
  const on = list.filter((m) => m.reminders_on).length;
  // The member who has gone quiet the longest, if anyone has
  const quiet = [...list].filter((m) => m.inactive && m.id !== meId).sort((a, b) => b.days_since_log - a.days_since_log)[0];

  const listCard = (
    <Box component="section" aria-label="Who has reminders on" sx={{ display: 'flex', flexDirection: 'column', gap: 1, flex: desktop ? '2 1 480px' : undefined, minWidth: 0, ...(desktop ? { ...CARD_SX, borderRadius: '22px', p: 2.5 } : {}) }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1.5 }}>
        <Typography component="h2" sx={desktop ? { fontSize: 18, fontWeight: 600 } : { ...SECTION_LABEL_SX, mx: 0.5 }}>
          Who has them on · {on} of {list.length}
        </Typography>
        {desktop && quiet && <NudgeButton member={quiet} label={`Nudge ${quiet.display_name}`} />}
      </Box>
      <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, ...(desktop ? {} : { ...CARD_SX, borderRadius: '18px' }), '& > li + li': { borderTop: `1px solid ${COLORS.divider}` } }}>
        {list.map((m) => (
          <Box key={m.id} component="li" sx={{ display: 'flex', alignItems: 'center', gap: 1.5, py: 1.5, px: desktop ? 0 : 1.75 }}>
            <InitialAvatar name={m.display_name} color={m.avatar_color} size={32} />
            <Typography sx={{ flex: 1, fontSize: 15, fontWeight: 600 }}>{m.display_name}</Typography>
            {desktop && <Typography sx={{ width: 110, fontSize: 13, color: COLORS.muted }}>{lastLogged(m)}</Typography>}
            <Typography sx={{ fontSize: 13, color: m.reminders_on ? COLORS.muted : COLORS.pace.behind }}>
              {m.reminders_on ? formatHour(m.reminder_hour) : 'Off'}
            </Typography>
          </Box>
        ))}
      </Box>
      {!desktop && quiet && <NudgeButton member={quiet} label={`Send a nudge to ${quiet.display_name}`} />}
    </Box>
  );

  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', flexDirection: desktop ? 'row' : 'column', gap: desktop ? 3 : 2.25, alignItems: desktop ? 'flex-start' : 'stretch' }}>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: desktop ? 3 : 2.25, flex: desktop ? '1 1 360px' : undefined, minWidth: 0 }}>
        <Stats desktop={desktop} />
        <Defaults settings={settings.data} desktop={desktop} />
      </Box>
      {listCard}
    </Box>
  );
}
