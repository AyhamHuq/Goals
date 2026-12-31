import React from 'react';
import { Box, ButtonBase } from '@mui/material';
import { addDays, format, parseISO } from 'date-fns';
import { useDayCompletions } from '../../hooks/useDailyCompletions';
import { COLORS, FONTS } from '../../theme/tokens';
import { weekDays } from '../../utils/week';
import { BackIcon, ChevronRightIcon } from '../shell/icons';

const shiftWeek = (day: string, weeks: number) => format(addDays(parseISO(day), weeks * 7), 'yyyy-MM-dd');

function WeekArrow({ label, tour, onClick, children }: { label: string; tour: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <ButtonBase
      data-tour={tour}
      aria-label={label}
      onClick={onClick}
      sx={{
        width: 28,
        alignSelf: 'stretch',
        borderRadius: '10px',
        color: COLORS.muted,
        '&:hover': { color: COLORS.ink },
        '&.Mui-focusVisible': { outline: `2px solid ${COLORS.ink}` },
      }}
    >
      {children}
    </ButtonBase>
  );
}

interface WeekStripProps {
  userId: string | undefined;
  selectedDay: string;
  today: string;
  onSelect: (day: string) => void;
  /** desktop: compact buttons in a bordered box beside the header */
  variant?: 'mobile' | 'desktop';
}

/**
 * The week around the selected day; a dot marks each closed-out day. Days ahead are quieter but can
 * be picked, to see the plan for them or log ahead. The arrows move a week at a time.
 */
export default function WeekStrip({ userId, selectedDay, today, onSelect, variant = 'mobile' }: WeekStripProps) {
  const days = weekDays(selectedDay, today);
  const { data: closed = [] } = useDayCompletions(userId, days[0].date, days[6].date);
  const closedSet = new Set(closed);
  const desktop = variant === 'desktop';

  return (
    <Box
      component="nav"
      data-tour="week"
      aria-label="Week"
      sx={
        desktop
          ? { display: 'flex', gap: 0.5, bgcolor: COLORS.surface, border: `1px solid ${COLORS.border}`, borderRadius: '16px', p: 0.5 }
          : { display: 'grid', gridTemplateColumns: '28px repeat(7, minmax(0, 1fr)) 28px', gap: 0.5, mx: -0.5 }
      }
    >
      <WeekArrow label="Previous week" tour="week-previous" onClick={() => onSelect(shiftWeek(selectedDay, -1))}>
        <BackIcon size={18} />
      </WeekArrow>
      {days.map((d) => {
        const isClosed = closedSet.has(d.date);
        return (
          <ButtonBase
            key={d.date}
            data-tour="week-day"
            data-tour-id={d.date}
            onClick={() => onSelect(d.date)}
            aria-label={`${d.label}${isClosed ? ', closed out' : ''}`}
            aria-current={d.isSelected ? 'date' : undefined}
            sx={{
              width: desktop ? 44 : 'auto',
              height: desktop ? 52 : 60,
              borderRadius: desktop ? '12px' : '14px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '3px',
              fontFamily: FONTS.body,
              bgcolor: d.isSelected ? COLORS.ink : 'transparent',
              color: d.isSelected ? '#FFFFFF' : d.isFuture ? COLORS.muted : COLORS.ink,
              '&:hover': d.isSelected ? {} : { bgcolor: COLORS.surface },
              '&.Mui-focusVisible': { outline: `2px solid ${COLORS.ink}`, outlineOffset: 1 },
            }}
          >
            <Box component="span" sx={{ fontSize: 11, fontWeight: 600, opacity: 0.8 }}>{d.letter}</Box>
            <Box component="span" sx={{ fontSize: desktop ? 15 : 16, fontWeight: 700 }}>{d.num}</Box>
            <Box
              component="span"
              sx={{
                width: desktop ? 4 : 5,
                height: desktop ? 4 : 5,
                borderRadius: '50%',
                bgcolor: isClosed ? (d.isSelected ? COLORS.successTint.dot : COLORS.pace.on) : 'transparent',
              }}
            />
          </ButtonBase>
        );
      })}
      <WeekArrow label="Next week" tour="week-next" onClick={() => onSelect(shiftWeek(selectedDay, 1))}>
        <ChevronRightIcon size={18} />
      </WeekArrow>
    </Box>
  );
}
