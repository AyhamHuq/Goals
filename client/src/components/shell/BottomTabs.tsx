import React from 'react';
import { NavLink } from 'react-router-dom';
import { Box } from '@mui/material';
import { COLORS } from '../../theme/tokens';
import { CalendarIcon, FamilyIcon, TodayIcon } from './icons';

export const BOTTOM_TABS_HEIGHT = 72;

const tabSx = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 0.5,
  textDecoration: 'none',
  fontSize: 12,
  fontWeight: 600,
  color: COLORS.muted,
  '&.active': { color: COLORS.ink, fontWeight: 700 },
} as const;

/** Phone navigation pinned to the bottom of the screen. */
export default function BottomTabs() {
  return (
    <Box
      component="nav"
      aria-label="Main"
      data-tour-bar
      sx={{
        position: 'fixed',
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 1100,
        display: 'grid',
        gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
        height: `calc(${BOTTOM_TABS_HEIGHT}px + env(safe-area-inset-bottom, 0px))`,
        pb: 'calc(8px + env(safe-area-inset-bottom, 0px))',
        boxSizing: 'border-box',
        bgcolor: COLORS.surface,
        borderTop: `1px solid ${COLORS.border}`,
      }}
    >
      <Box component={NavLink} to="/dashboard" data-tour="nav-today" sx={tabSx}>
        <TodayIcon />
        Today
      </Box>
      <Box component={NavLink} to="/group" data-tour="nav-family" sx={tabSx}>
        <FamilyIcon />
        Family
      </Box>
      <Box component={NavLink} to="/history" data-tour="nav-history" sx={tabSx}>
        <CalendarIcon />
        History
      </Box>
    </Box>
  );
}
