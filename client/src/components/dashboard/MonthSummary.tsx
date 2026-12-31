import React from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Box, Typography } from '@mui/material';
import { PersonalDashboardResponse, Season } from '../../types';
import { followsTheMoon, seasonBaseName, seasonDay } from '../../utils/seasons';
import { CARD_SX, COLORS } from '../../theme/tokens';
import { formatShortDate } from '../../utils/dates';
import { isActive } from '../../utils/goalStatus';
import { isResting, paceStatus } from '../../utils/pace';
import { monthStats as monthAverage } from '../../utils/goalMonth';
import { Figure, Pill } from '../shared/ui';
import { CalendarIcon, FlameIcon, GiftIcon, MoonIcon } from '../shell/icons';

/** "Challenge: 6 days left", or a note while the winner is being picked. */
function challengeText(challenge: NonNullable<PersonalDashboardResponse['active_challenge']>): string {
  if (challenge.status === 'judging') return 'Challenge: picking a winner';
  const n = challenge.days_remaining;
  return `Challenge: ${n} day${n === 1 ? '' : 's'} left`;
}

/** On pace counts the running goals; the month's average also takes those that ended in it. */
function monthStats(data: PersonalDashboardResponse) {
  const goals = data.goals.filter(isActive);
  // A goal resting today is not behind, so it counts with those on pace
  const onCount = goals.filter((g) => isResting(g, data.selected_day) || paceStatus(g, data.selected_day) === 'on').length;
  const { avg } = monthAverage([...goals, ...data.ended.filter(isActive)]);
  return { onCount, total: goals.length, avg, monthPct: (data.days_elapsed / data.days_in_month) * 100 };
}

interface SummaryProps {
  data: PersonalDashboardResponse;
  /** The season running on the day shown */
  season?: Season | null;
  /** The day shown is ahead of today: the figures are where things would stand by then */
  future?: boolean;
}

/** "Ramadan, day 3" while a season runs. */
function SeasonPill({ season, day }: { season: Season; day: string }) {
  const Icon = followsTheMoon(season.name) ? MoonIcon : CalendarIcon;
  return (
    <Pill bg={COLORS.info.bg} fg={COLORS.info.fg} icon={<Icon size={14} />}>
      {seasonBaseName(season.name)}, day {seasonDay(season, day).day}
    </Pill>
  );
}

/** Phone: one card with goals on pace, month progress, streak, season and challenge chips. */
export function MonthSummaryCard({ data, season, future }: SummaryProps) {
  const { onCount, total, monthPct } = monthStats(data);
  return (
    <Box component="section" aria-label="Month summary" sx={{ ...CARD_SX, p: 2, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 1 }}>
        <Typography sx={{ fontSize: 17, fontWeight: 600, lineHeight: 1.35 }}>
          {future ? 'On pace for' : 'On pace with'}{' '}
          <Box component="span" sx={{ color: COLORS.pace.on }}>
            {onCount} of {total}
          </Box>{' '}
          goal{total === 1 ? '' : 's'}
          {future ? ` by ${formatShortDate(data.selected_day)}` : ''}
        </Typography>
        <Typography component="span" sx={{ fontSize: 13, color: COLORS.muted, fontWeight: 500, whiteSpace: 'nowrap' }}>
          Day {data.days_elapsed} of {data.days_in_month}
        </Typography>
      </Box>
      <Box
        role="progressbar"
        aria-label="Month elapsed"
        aria-valuenow={Math.round(monthPct)}
        aria-valuemin={0}
        aria-valuemax={100}
        sx={{ height: 4, borderRadius: 2, bgcolor: COLORS.track, overflow: 'hidden' }}
      >
        <Box sx={{ width: `${monthPct}%`, height: '100%', bgcolor: COLORS.ink }} />
      </Box>
      {(data.streak > 0 || season || data.active_challenge) && (
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          {data.streak > 0 && (
            <Pill tour="streak" bg={COLORS.streak.bg} fg={COLORS.streak.fg} icon={<FlameIcon size={14} />}>
              {data.streak}-day streak
            </Pill>
          )}
          {season && <SeasonPill season={season} day={data.selected_day} />}
          {data.active_challenge && (
            <Box component={RouterLink} to="/group" sx={{ textDecoration: 'none', borderRadius: '999px' }}>
              <Pill bg={COLORS.info.bg} fg={COLORS.info.fg} icon={<GiftIcon size={14} />}>
                {challengeText(data.active_challenge)}
              </Pill>
            </Box>
          )}
        </Box>
      )}
    </Box>
  );
}

function Tile({ label, children, tint, tour }: { label: string; children: React.ReactNode; tint?: boolean; tour?: string }) {
  return (
    <Box
      data-tour={tour}
      sx={{
        bgcolor: tint ? COLORS.challenge.bg : COLORS.surface,
        border: `1px solid ${tint ? COLORS.challenge.border : COLORS.border}`,
        borderRadius: '18px',
        p: '16px 18px',
        display: 'flex',
        flexDirection: 'column',
        gap: 0.5,
        color: COLORS.ink,
        textDecoration: 'none',
        height: '100%',
        boxSizing: 'border-box',
      }}
    >
      <Typography component="span" sx={{ fontSize: 13, fontWeight: 600, color: tint ? COLORS.challenge.label : COLORS.muted }}>
        {label}
      </Typography>
      <Figure size={26}>{children}</Figure>
    </Box>
  );
}

/** Desktop: a row of stat tiles. */
export function MonthSummaryTiles({ data, season, future }: SummaryProps) {
  const { onCount, total, avg } = monthStats(data);
  const challenge = data.active_challenge;
  return (
    <Box
      component="section"
      aria-label="Month summary"
      sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 1.5 }}
    >
      <Tile label={future ? `On pace by ${formatShortDate(data.selected_day)}` : 'On pace'}>
        <Box component="span" sx={{ color: COLORS.pace.on }}>{onCount}</Box> of {total} goal{total === 1 ? '' : 's'}
      </Tile>
      <Tile label="Streak" tour="streak">
        {data.streak} day{data.streak === 1 ? '' : 's'}
      </Tile>
      <Tile label="Month so far">{avg}%</Tile>
      {season && (
        <Tile label={seasonBaseName(season.name)}>
          Day {seasonDay(season, data.selected_day).day} of {seasonDay(season, data.selected_day).length}
        </Tile>
      )}
      {challenge && (
        <Box component={RouterLink} to="/group" sx={{ textDecoration: 'none', borderRadius: '18px' }}>
          <Tile label={challenge.gift_card_name ? `${challenge.gift_card_name} challenge` : 'Gift card challenge'} tint>
            {challenge.status === 'judging'
              ? 'Picking a winner'
              : `${challenge.days_remaining} day${challenge.days_remaining === 1 ? '' : 's'} left`}
          </Tile>
        </Box>
      )}
    </Box>
  );
}
