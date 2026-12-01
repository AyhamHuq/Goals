import React from 'react';
import { NavLink } from 'react-router-dom';
import { Box, ButtonBase, Typography } from '@mui/material';
import { useUserContext } from '../../context/UserContext';
import { useGoalTypeRequests } from '../../hooks/useCategories';
import { useCurrentGroup, useJoinRequests } from '../../hooks/useGroups';
import { useSignOut } from '../../hooks/useSignOut';
import { COLORS, FONTS } from '../../theme/tokens';
import { InitialAvatar } from '../shared/ui';
import { BellIcon, CalendarIcon, FamilyIcon, LogoMark, ShieldIcon, TodayIcon } from './icons';

export const SIDE_NAV_WIDTH = 232;

const itemSx = {
  height: 44,
  px: 1.5,
  borderRadius: '12px',
  border: '1px solid transparent',
  display: 'flex',
  alignItems: 'center',
  gap: 1.25,
  textDecoration: 'none',
  fontSize: 14,
  fontWeight: 600,
  color: COLORS.muted,
  '&:hover': { color: COLORS.ink },
  '&.active': { bgcolor: COLORS.surface, borderColor: COLORS.border, color: COLORS.ink },
} as const;

function NavItem({ to, icon, children, badge }: { to: string; icon: React.ReactNode; children: React.ReactNode; badge?: number }) {
  return (
    <Box component={NavLink} to={to} sx={itemSx}>
      {icon}
      <Box component="span" sx={{ flex: 1 }}>{children}</Box>
      {badge ? (
        <Box
          component="span"
          aria-label={`${badge} pending`}
          sx={{
            height: 22,
            minWidth: 22,
            px: '6px',
            boxSizing: 'border-box',
            borderRadius: '11px',
            bgcolor: COLORS.ink,
            color: '#FFFFFF',
            fontSize: 12,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {badge}
        </Box>
      ) : null}
    </Box>
  );
}

/** Desktop navigation: Today / Family / History, group management, and the signed-in user. */
export default function SideNav({ onOpenNotifications }: { onOpenNotifications: () => void }) {
  const { selectedUser } = useUserContext();
  const isAdmin = selectedUser?.role === 'admin';
  const group = useCurrentGroup();
  const requests = useJoinRequests(isAdmin);
  const signOut = useSignOut();
  const typeRequests = useGoalTypeRequests(isAdmin);
  // Join requests and goal type / unit proposals both wait on the admin
  const pending = (requests.data?.requests.length ?? 0) + (typeRequests.data?.types.length ?? 0) + (typeRequests.data?.units.length ?? 0);

  return (
    <Box
      component="aside"
      sx={{
        width: SIDE_NAV_WIDTH,
        flexShrink: 0,
        position: 'sticky',
        top: 0,
        height: '100vh',
        boxSizing: 'border-box',
        px: 2,
        py: 3.5,
        borderRight: `1px solid ${COLORS.border}`,
        display: 'flex',
        flexDirection: 'column',
        gap: 3.5,
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, px: 1 }}>
        <LogoMark />
        <Typography component="span" sx={{ fontFamily: FONTS.display, fontSize: 17, fontWeight: 600 }}>
          Family Goals
        </Typography>
      </Box>

      <Box component="nav" aria-label="Main" sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
        <NavItem to="/dashboard" icon={<TodayIcon size={20} />}>Today</NavItem>
        <NavItem to="/group" icon={<FamilyIcon size={20} />}>Family</NavItem>
        <NavItem to="/history" icon={<CalendarIcon size={20} />}>History</NavItem>
        <Box sx={{ height: '1px', bgcolor: COLORS.border, mx: 1.5, my: 1 }} />
        <NavItem to="/members" icon={<ShieldIcon size={20} />} badge={isAdmin ? pending : undefined}>
          {isAdmin ? 'Manage group' : 'Members'}
        </NavItem>
        <ButtonBase onClick={onOpenNotifications} sx={{ ...itemSx, justifyContent: 'flex-start', fontFamily: FONTS.body }}>
          <BellIcon size={20} />
          <Box component="span">Reminders</Box>
        </ButtonBase>
      </Box>

      {selectedUser && (
        <Box sx={{ mt: 'auto', display: 'flex', alignItems: 'center', gap: 1.25, p: 1 }}>
          <InitialAvatar name={selectedUser.display_name} color={selectedUser.avatar_color} size={36} />
          <Box sx={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 }}>
            <Typography component="span" noWrap sx={{ fontSize: 14, fontWeight: 600 }}>
              {selectedUser.display_name}
            </Typography>
            <Typography component="span" noWrap sx={{ fontSize: 12, color: COLORS.muted }}>
              {isAdmin ? 'Admin' : (group.data?.name ?? 'Member')}
            </Typography>
          </Box>
          <ButtonBase
            onClick={() => void signOut()}
            sx={{ fontSize: 13, fontWeight: 600, color: COLORS.ink, fontFamily: FONTS.body, minHeight: 32, px: 0.5 }}
          >
            Sign out
          </ButtonBase>
        </Box>
      )}
    </Box>
  );
}
