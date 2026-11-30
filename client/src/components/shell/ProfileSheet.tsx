import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Box, Drawer, List, ListItemButton, ListItemIcon, ListItemText, Typography } from '@mui/material';
import { useUserContext } from '../../context/UserContext';
import { useSignOut } from '../../hooks/useSignOut';
import { COLORS } from '../../theme/tokens';
import { InitialAvatar } from '../shared/ui';
import { BellIcon, ShieldIcon, SignOutIcon } from './icons';

/** Phone settings sheet opened from the avatar on Today: members, reminders, sign out. */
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
  const signOut = useSignOut();
  if (!selectedUser) return null;
  const isAdmin = selectedUser.role === 'admin';

  const itemTextProps = { primaryTypographyProps: { fontWeight: 600, fontSize: 15, color: COLORS.ink } };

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
        <InitialAvatar name={selectedUser.display_name} color={selectedUser.avatar_color} size={44} />
        <Box>
          <Typography sx={{ fontSize: 17, fontWeight: 600 }}>{selectedUser.display_name}</Typography>
          <Typography sx={{ fontSize: 13, color: COLORS.muted }}>{isAdmin ? 'Group admin' : 'Signed in'}</Typography>
        </Box>
      </Box>
      <List disablePadding sx={{ px: 1.5 }}>
        <ListItemButton
          onClick={() => {
            onClose();
            navigate('/members');
          }}
          sx={{ minHeight: 48 }}
        >
          <ListItemIcon sx={{ minWidth: 36, color: COLORS.ink }}>
            <ShieldIcon size={20} />
          </ListItemIcon>
          <ListItemText primary="Members" {...itemTextProps} />
        </ListItemButton>
        <ListItemButton
          onClick={() => {
            onClose();
            onOpenNotifications();
          }}
          sx={{ minHeight: 48 }}
        >
          <ListItemIcon sx={{ minWidth: 36, color: COLORS.ink }}>
            <BellIcon size={20} />
          </ListItemIcon>
          <ListItemText primary="Reminders" {...itemTextProps} />
        </ListItemButton>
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
      </List>
    </Drawer>
  );
}
