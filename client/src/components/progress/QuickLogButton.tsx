import React, { useState } from 'react';
import { ButtonBase } from '@mui/material';
import { GoalWithProgress } from '../../types';
import { COLORS, FONTS } from '../../theme/tokens';
import { getMonthlyLabel } from '../../utils/frequency';
import { canLogOn } from '../../utils/goalMonth';
import { PlusIcon } from '../shell/icons';
import ProgressLogDialog from './ProgressLogDialog';

interface QuickLogButtonProps {
  goal: GoalWithProgress & { id: string };
  /** The day on screen, YYYY-MM-DD: no button outside the goal's dates */
  day: string;
  /** Compact height for the desktop card */
  compact?: boolean;
}

/** The outlined "+ Log" pill on a goal card; opens the log sheet. */
export default function QuickLogButton({ goal, day, compact = false }: QuickLogButtonProps) {
  const [open, setOpen] = useState(false);
  const title = goal.title || getMonthlyLabel(goal);
  const verb = goal.goal_type === 'measurement' ? 'Log measurement for' : 'Log progress for';

  if (!canLogOn(goal, day)) return null;

  return (
    <>
      <ButtonBase
        data-tour="log-button"
        aria-label={`${verb} ${title}`}
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
        sx={{
          height: compact ? 40 : 44,
          px: compact ? 1.75 : 2,
          gap: 0.75,
          flexShrink: 0,
          borderRadius: '999px',
          border: `1px solid ${COLORS.control}`,
          bgcolor: COLORS.bg,
          color: COLORS.ink,
          fontFamily: FONTS.body,
          fontSize: compact ? 13 : 14,
          fontWeight: 600,
          '&:hover': { borderColor: COLORS.ink },
          '&.Mui-focusVisible': { outline: `2px solid ${COLORS.ink}`, outlineOffset: 2 },
        }}
      >
        <PlusIcon size={16} />
        Log
      </ButtonBase>
      {/* React events bubble out of the dialog's portal; keep them from opening the card
          underneath. "contents": an empty box here would take a place in the card's row */}
      <span style={{ display: 'contents' }} onClick={(e) => e.stopPropagation()}>
        <ProgressLogDialog open={open} onClose={() => setOpen(false)} goal={goal} />
      </span>
    </>
  );
}
