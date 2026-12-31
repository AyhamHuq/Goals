import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Box, Drawer, List, ListItemButton, ListItemIcon, ListItemText, Typography } from '@mui/material';
import { useUserContext } from '../../context/UserContext';
import { useCurrentGroup } from '../../hooks/useGroups';
import { useManageCounts } from '../../hooks/useManage';
import { useSignOut } from '../../hooks/useSignOut';
import { usePractice } from '../../practice/PracticeContext';
import { COLORS } from '../../theme/tokens';
import { formatHour } from '../manage/format';
import { InitialAvatar } from '../shared/ui';
import { useOpenTour } from '../tour/useOpenTour';
import { BellIcon, CompassIcon, ShieldIcon, SignOutIcon } from './icons';

/** Phone settings sheet opened from the avatar on Today: Manage group (admins), reminders, sign out. */
export default function ProfileSheet({
  open,
  onClose,
  onOpenNotifications,
}: {
  open: boolean;
  onClose: () => void;
  onOpenNotifications: () => void;
}) {
  const navigate = useNavigate();
  const { selectedUser } = useUserContext();
  const group = useCurrentGroup();
  const signOut = useSignOut();
  const openTour = useOpenTour();
  const { on: practising } = usePractice();
  const isAdmin = selectedUser?.role === 'admin';
  const pending = useManageCounts(isAdmin).total;
  if (!selectedUser) return null;

  const itemTextProps = { primaryTypographyProps: { fontWeight: 600, fontSize: 15, color: COLORS.ink } };
  const go = (path: string) => {
    onClose();
    navigate(path);
  };

  return (
    <Drawer
      anchor="bottom"
      open={open}
      onClose={onClose}
      PaperProps={{
        sx: {
          borderTopLeftRadius: 28,
          borderTopRightRadius: 28,
          pb: 'calc(12px + env(safe-area-inset-bottom, 0px))',
          maxWidth: 560,
          mx: 'auto',
        },
      }}
    >
      <Box sx={{ width: 40, height: 4, borderRadius: 2, bgcolor: COLORS.control, alignSelf: 'center', mt: 1.5 }} />
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: 2.5, pt: 2, pb: 1.5 }}>
        <InitialAvatar name={selectedUser.display_name} color={selectedUser.avatar_color} size={52} />
        <Box>
          <Typography sx={{ fontSize: 18, fontWeight: 600 }}>{selectedUser.display_name}</Typography>
          <Typography sx={{ fontSize: 13, color: COLORS.muted }}>
            {isAdmin ? `Admin${group.data?.name ? ` of ${group.data.name}` : ''}` : 'Signed in'}
          </Typography>
        </Box>
      </Box>

      {isAdmin && (
        <Box
          component="button"
          type="button"
          onClick={() => go('/members')}
          sx={{ mx: 2.5, mb: 1.5, p: 1.75, display: 'flex', alignItems: 'center', gap: 1.5, border: 'none', borderRadius: '18px', bgcolor: COLORS.ink, color: '#FFFFFF', textAlign: 'left', cursor: 'pointer', font: 'inherit' }}
        >
          <Box component="span" aria-hidden="true" sx={{ width: 36, height: 36, borderRadius: '12px', bgcolor: 'rgba(255,255,255,0.14)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <ShieldIcon size={18} />
          </Box>
          <Box component="span" sx={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '2px' }}>
            <Box component="span" sx={{ fontSize: 16, fontWeight: 600 }}>Manage group</Box>
            <Box component="span" sx={{ fontSize: 13, color: '#D9D5CC' }}>Insights, challenges, members and more</Box>
          </Box>
          {pending > 0 && (
            <Box component="span" aria-label={`${pending} pending`} sx={{ height: 24, minWidth: 24, px: '7px', boxSizing: 'border-box', borderRadius: '12px', bgcolor: '#F2B366', color: COLORS.ink, fontSize: 12, fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
              {pending}
            </Box>
          )}
        </Box>
      )}

      <List disablePadding sx={{ px: 1.5 }}>
        {!isAdmin && (
          <ListItemButton onClick={() => go('/members')} sx={{ minHeight: 48 }}>
            <ListItemIcon sx={{ minWidth: 36, color: COLORS.ink }}>
              <ShieldIcon size={20} />
            </ListItemIcon>
            <ListItemText primary="Members" {...itemTextProps} />
          </ListItemButton>
        )}
        <ListItemButton
          data-tour="nav-notifications"
          onClick={() => {
            onClose();
            onOpenNotifications();
          }}
          sx={{ minHeight: 48 }}
        >
          <ListItemIcon sx={{ minWidth: 36, color: COLORS.ink }}>
            <BellIcon size={20} />
          </ListItemIcon>
          <ListItemText primary="My notifications" {...itemTextProps} />
          <Typography component="span" sx={{ fontSize: 13, color: COLORS.muted }}>
            {selectedUser.push_reminders_enabled ? formatHour(selectedUser.reminder_hour ?? 20) : 'Off'}
          </Typography>
        </ListItemButton>
        <ListItemButton
          onClick={() => {
            onClose();
            void openTour();
          }}
          sx={{ minHeight: 48 }}
        >
          <ListItemIcon sx={{ minWidth: 36, color: COLORS.ink }}>
            <CompassIcon size={20} />
          </ListItemIcon>
          <ListItemText primary="Take the tour" {...itemTextProps} />
        </ListItemButton>
        {/* Practice is left with its own bar, and stays signed in */}
        {!practising && (
          <ListItemButton
            onClick={() => {
              onClose();
              void signOut();
            }}
            sx={{ minHeight: 48 }}
          >
            <ListItemIcon sx={{ minWidth: 36, color: COLORS.ink }}>
              <SignOutIcon size={20} />
            </ListItemIcon>
            <ListItemText primary="Sign out" {...itemTextProps} />
          </ListItemButton>
        )}
      </List>
    </Drawer>
  );
}
