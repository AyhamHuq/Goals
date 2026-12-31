import React from 'react';
import { Box, ButtonBase } from '@mui/material';
import { COLORS, FONTS } from '../../theme/tokens';
import { ChevronRightIcon, FlagIcon } from '../shell/icons';

/** "A big goal", above the goal types on the workshop's first step. */
export default function BigGoalEntry({ onClick }: { onClick: () => void }) {
  return (
    <ButtonBase
      data-tour="big-goal-entry"
      onClick={onClick}
      sx={{
        p: 1.75,
        gap: 1.75,
        display: 'flex',
        alignItems: 'center',
        textAlign: 'left',
        borderRadius: '18px',
        border: `1px solid ${COLORS.border}`,
        bgcolor: COLORS.surface,
        color: COLORS.ink,
        fontFamily: FONTS.body,
        '&.Mui-focusVisible': { outline: `2px solid ${COLORS.ink}`, outlineOffset: 2 },
      }}
    >
      <Box
        component="span"
        aria-hidden="true"
        sx={{ width: 44, height: 44, flexShrink: 0, borderRadius: '14px', bgcolor: COLORS.segBg, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
      >
        <FlagIcon size={22} />
      </Box>
      <Box component="span" sx={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '2px' }}>
        <Box component="span" sx={{ fontSize: 16, fontWeight: 600 }}>
          A big goal
        </Box>
        <Box component="span" sx={{ fontSize: 13, lineHeight: 1.45, color: COLORS.muted }}>
          Like a sub-20 5K. Split it into smaller goals, or just keep it in sight.
        </Box>
      </Box>
      <ChevronRightIcon size={20} />
    </ButtonBase>
  );
}
