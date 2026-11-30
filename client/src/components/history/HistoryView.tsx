import React, { useState } from 'react';
import { Box, ButtonBase, Skeleton, Typography } from '@mui/material';
import { format, parseISO } from 'date-fns';
import { useUserContext } from '../../context/UserContext';
import { useHistoryPeriods } from '../../hooks/useHistory';
import { CARD_SX, COLORS, FONTS } from '../../theme/tokens';
import { Figure } from '../shared/ui';
import { ChevronRightIcon } from '../shell/icons';
import { useIsDesktop } from '../shell/shell';
import ArchivedMonthDetail from './ArchivedMonthDetail';
import { useMonthSummary } from '../../hooks/useMonthSummary';

/** One month in the list: name, completed goals, closed-out days and the average. */
function MonthRow({
  periodKey,
  userId,
  selected,
  onSelect,
  variant,
}: {
  periodKey: string;
  userId: string;
  selected: boolean;
  onSelect: () => void;
  variant: 'mobile' | 'desktop';
}) {
  const s = useMonthSummary(userId, periodKey);
  const desktop = variant === 'desktop';
  const sub = s.loading
    ? 'Loading…'
    : `${s.completed} of ${s.goals.length} completed · ${s.closedDays.length} days${desktop ? '' : ' closed out'}`;

  return (
    <ButtonBase
      onClick={onSelect}
      aria-current={selected ? 'true' : undefined}
      sx={{
        width: '100%',
        display: 'flex',
        alignItems: 'center',
        gap: 1.5,
        minHeight: 44,
        p: desktop ? 1.5 : '14px 16px',
        borderRadius: desktop ? '14px' : 0,
        bgcolor: desktop && selected ? '#F0EEE8' : 'transparent',
        textAlign: 'left',
        fontFamily: FONTS.body,
        color: COLORS.ink,
        '&:hover': { bgcolor: desktop ? '#F0EEE8' : 'action.hover' },
      }}
    >
      <Box component="span" sx={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '2px' }}>
        <Box component="span" sx={{ fontSize: 15, fontWeight: 600 }}>
          {format(parseISO(`${periodKey}-01`), 'MMMM')}
        </Box>
        <Box component="span" sx={{ fontSize: desktop ? 12 : 13, color: COLORS.muted }}>{sub}</Box>
      </Box>
      {desktop && (
        <Box component="span" sx={{ width: 64, height: 6, borderRadius: 3, bgcolor: COLORS.track, overflow: 'hidden' }}>
          <Box component="span" sx={{ display: 'block', width: `${s.avg}%`, height: '100%', bgcolor: COLORS.ink }} />
        </Box>
      )}
      <Figure size={desktop ? 16 : 18} sx={{ width: 40, textAlign: 'right' }}>
        {s.loading ? '' : `${s.avg}%`}
      </Figure>
      {!desktop && (
        <Box component="span" sx={{ color: COLORS.muted, display: 'flex' }}>
          <ChevronRightIcon size={18} />
        </Box>
      )}
    </ButtonBase>
  );
}

export default function HistoryView() {
  const { selectedUser } = useUserContext();
  const isDesktop = useIsDesktop();
  const currentMonth = format(new Date(), 'yyyy-MM');
  const { data: periods = [], isLoading } = useHistoryPeriods(selectedUser?.id);
  const pastPeriods = periods.filter((p) => p < currentMonth);
  const [selected, setSelected] = useState<string | null>(null);
  const shown = selected && pastPeriods.includes(selected) ? selected : (pastPeriods[0] ?? null);
  const years = Array.from(new Set(pastPeriods.map((p) => p.slice(0, 4))));

  const header = (
    <Box component="header" sx={{ display: 'flex', flexDirection: 'column', gap: '2px', pt: isDesktop ? 0 : 1.5 }}>
      <Typography component="span" sx={{ fontSize: isDesktop ? 14 : 13, fontWeight: 600, color: COLORS.muted }}>
        {years.length ? years.join(' – ') : format(new Date(), 'yyyy')}
      </Typography>
      <Typography component="h1" variant="h4" sx={{ fontSize: isDesktop ? 34 : undefined }}>
        History
      </Typography>
    </Box>
  );

  if (isLoading || !selectedUser) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        {header}
        <Skeleton variant="rounded" height={240} sx={{ borderRadius: '20px' }} />
      </Box>
    );
  }

  if (!shown) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        {header}
        <Box sx={{ ...CARD_SX, p: 4, textAlign: 'center' }}>
          <Typography component="h2" sx={{ fontSize: 18, fontWeight: 600, mb: 0.5 }}>
            Nothing here yet
          </Typography>
          <Typography variant="body2">Each month shows up here once it's over.</Typography>
        </Box>
      </Box>
    );
  }

  if (isDesktop) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
        {header}
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 3, alignItems: 'flex-start' }}>
          <Box component="nav" aria-label="Months" sx={{ ...CARD_SX, flex: '1 1 280px', minWidth: 0, p: 1, display: 'flex', flexDirection: 'column', gap: '2px' }}>
            {pastPeriods.map((pk) => (
              <MonthRow key={pk} periodKey={pk} userId={selectedUser.id} selected={pk === shown} onSelect={() => setSelected(pk)} variant="desktop" />
            ))}
          </Box>
          <Box sx={{ flex: '2 1 480px', minWidth: 0 }}>
            <ArchivedMonthDetail periodKey={shown} userId={selectedUser.id} variant="desktop" />
          </Box>
        </Box>
      </Box>
    );
  }

  const others = pastPeriods.filter((p) => p !== shown);
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      {header}
      <ArchivedMonthDetail periodKey={shown} userId={selectedUser.id} />
      {others.length > 0 && (
        <Box component="nav" aria-label="Other months" sx={{ ...CARD_SX, display: 'flex', flexDirection: 'column', '& > * + *': { borderTop: `1px solid ${COLORS.divider}` } }}>
          {others.map((pk) => (
            <MonthRow
              key={pk}
              periodKey={pk}
              userId={selectedUser.id}
              selected={false}
              onSelect={() => {
                setSelected(pk);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              variant="mobile"
            />
          ))}
        </Box>
      )}
    </Box>
  );
}
