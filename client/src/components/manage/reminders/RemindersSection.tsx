import React, { useState } from 'react';
import { Alert, Box, Button, CircularProgress, Switch, Typography } from '@mui/material';
import { useUserContext } from '../../../context/UserContext';
import { useToast } from '../../Toast';
import { useManageMembers, useManageSettings, useNudgeMember, useUpdateManageSettings } from '../../../hooks/useManage';
import type { ManageMember, ManageSettings } from '../../../api/manage';
import { CARD_SX, COLORS, SECTION_LABEL_SX } from '../../../theme/tokens';
import { InitialAvatar } from '../../shared/ui';
import { useIsDesktop } from '../../shell/shell';
import { errorMessage } from '../errorMessage';
import { formatHour, plural } from '../format';
import HourChoice from '../HourChoice';

function Defaults({ settings, desktop }: { settings: ManageSettings; desktop: boolean }) {
  const update = useUpdateManageSettings();
  const [error, setError] = useState<string | null>(null);

  const save = async (change: Parameters<typeof update.mutateAsync>[0]) => {
    setError(null);
    try {
      await update.mutateAsync(change);
    } catch (err) {
      setError(errorMessage(err, 'Could not save that setting.'));
    }
  };

  return (
    <Box component="section" aria-label="Group defaults" sx={{ ...CARD_SX, borderRadius: desktop ? '22px' : '18px', p: desktop ? 2.5 : 1.75, display: 'flex', flexDirection: 'column', gap: 2, flex: desktop ? '1 1 360px' : undefined, minWidth: 0 }}>
      {desktop && <Typography component="h2" sx={{ fontSize: 18, fontWeight: 600 }}>Group defaults</Typography>}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
        <Box sx={{ flex: 1 }}>
          <Typography id="default-reminder-label" sx={{ fontSize: 15, fontWeight: 600 }}>Daily reminder for new members</Typography>
          <Typography sx={{ fontSize: 13, color: COLORS.muted }}>Members can change their own time</Typography>
        </Box>
        <Switch
          checked={settings.reminder_default_enabled}
          disabled={update.isPending}
          onChange={(e) => void save({ reminder_default_enabled: e.target.checked })}
          inputProps={{ role: 'switch', 'aria-labelledby': 'default-reminder-label' }}
        />
      </Box>
      <HourChoice
        value={settings.reminder_default_hour}
        disabled={!settings.reminder_default_enabled || update.isPending}
        onChange={(hour) => void save({ reminder_default_hour: hour })}
        ariaLabel="Default reminder time"
      />
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, pt: 2, borderTop: `1px solid ${COLORS.divider}` }}>
        <Box sx={{ flex: 1 }}>
          <Typography id="closeout-label" sx={{ fontSize: 15, fontWeight: 600 }}>Remind before a day closes</Typography>
          <Typography sx={{ fontSize: 13, color: COLORS.muted }}>
            One nudge if nothing&apos;s logged by {formatHour(settings.closeout_hour)}
          </Typography>
        </Box>
        <Switch
          checked={settings.closeout_reminder_enabled}
          disabled={update.isPending}
          onChange={(e) => void save({ closeout_reminder_enabled: e.target.checked })}
          inputProps={{ role: 'switch', 'aria-labelledby': 'closeout-label' }}
        />
      </Box>
      {error && <Alert severity="error" role="alert">{error}</Alert>}
    </Box>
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
          const code = errorMessage(err, '');
          showToast({
            severity: 'error',
            message:
              code === 'no_devices'
                ? `${member.display_name} hasn't turned notifications on`
                : code === 'already_nudged'
                  ? `${member.display_name} was already nudged today`
                  : 'Could not send the nudge',
          });
        }
      }}
    >
      {sent ? 'Nudged' : label}
    </Button>
  );
}

/** Manage group → Reminders: the group's defaults, and who has reminders on. */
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
      <Defaults settings={settings.data} desktop={desktop} />
      {listCard}
    </Box>
  );
}
