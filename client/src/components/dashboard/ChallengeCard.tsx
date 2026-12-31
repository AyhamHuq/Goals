import React from 'react';
import { Box, Typography } from '@mui/material';
import { format, parseISO, subDays } from 'date-fns';
import { ActiveChallengeInfo } from '../../types';
import { COLORS } from '../../theme/tokens';
import { Figure } from '../shared/ui';

function prize(challenge: ActiveChallengeInfo): string {
  if (!challenge.gift_card_name) return 'Gift card';
  const amount = challenge.gift_card_amount ? `$${challenge.gift_card_amount} ` : '';
  return `${amount}${challenge.gift_card_name} gift card`;
}

/** The family's consistency challenge: prize, time left and who is leading. */
export default function ChallengeCard({
  challenge,
  currentUserId,
  variant = 'mobile',
}: {
  challenge: ActiveChallengeInfo;
  currentUserId?: string;
  variant?: 'mobile' | 'desktop';
}) {
  const judging = challenge.status === 'judging';
  const elapsedPct = challenge.total_days > 0 ? ((challenge.total_days - challenge.days_remaining) / challenge.total_days) * 100 : 100;
  const end = parseISO(challenge.end_date.slice(0, 10));
  const start = subDays(end, Math.max(challenge.total_days - 1, 0));
  // The admin picks the leader, weighing consistency, goal difficulty and progress
  const pickedBy = challenge.leader_set_by_name
    ? `, picked by ${challenge.leader_set_by_name} for consistency, goal difficulty and progress.`
    : '.';
  const leader = challenge.leader_name
    ? (challenge.leader_id === currentUserId ? 'You are leading' : `${challenge.leader_name} is leading`) + pickedBy
    : null;
  const daysLeft = `${challenge.days_remaining} day${challenge.days_remaining === 1 ? '' : 's'} left`;

  const bar = (
    <Box sx={{ height: variant === 'desktop' ? 6 : 4, borderRadius: 3, bgcolor: COLORS.challenge.track, overflow: 'hidden' }}>
      <Box sx={{ width: `${Math.min(100, Math.max(0, elapsedPct))}%`, height: '100%', bgcolor: COLORS.challenge.bar }} />
    </Box>
  );

  return (
    <Box
      component="section"
      aria-label="Gift card challenge"
      data-tour="challenge"
      sx={{
        bgcolor: COLORS.challenge.bg,
        border: `1px solid ${COLORS.challenge.border}`,
        borderRadius: variant === 'desktop' ? '22px' : '20px',
        p: variant === 'desktop' ? '20px 24px' : 2,
        display: 'flex',
        flexDirection: variant === 'desktop' ? 'row' : 'column',
        flexWrap: 'wrap',
        alignItems: variant === 'desktop' ? 'center' : 'stretch',
        gap: variant === 'desktop' ? 3 : 1.5,
      }}
    >
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 1.5, flex: variant === 'desktop' ? '1 1 240px' : undefined }}>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
          <Typography component="span" sx={{ fontSize: 12, fontWeight: 600, color: COLORS.challenge.label, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
            Consistency challenge
          </Typography>
          <Typography component="span" sx={{ fontSize: variant === 'desktop' ? 20 : 17, fontWeight: 600 }}>
            {prize(challenge)}
          </Typography>
          {variant === 'desktop' && (
            <Typography component="span" sx={{ fontSize: 14, color: '#5E584F' }}>
              {judging ? 'The challenge has ended; the winner is being picked.' : 'Log every day to win.'} {leader}
            </Typography>
          )}
        </Box>
        {variant === 'mobile' && !judging && (
          <Box sx={{ textAlign: 'right' }}>
            <Figure size={28} sx={{ lineHeight: 1 }}>{challenge.days_remaining}</Figure>
            <Typography component="span" sx={{ display: 'block', fontSize: 12, color: COLORS.challenge.label }}>
              day{challenge.days_remaining === 1 ? '' : 's'} left
            </Typography>
          </Box>
        )}
      </Box>

      {variant === 'desktop' ? (
        <Box sx={{ flex: '2 1 280px', display: 'flex', flexDirection: 'column', gap: 1 }}>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: COLORS.challenge.label, fontWeight: 600 }}>
            <span>{format(start, 'MMM d')}</span>
            <span>{judging ? 'Ended' : daysLeft}</span>
            <span>{format(end, 'MMM d')}</span>
          </Box>
          {bar}
        </Box>
      ) : (
        <>
          {bar}
          <Typography sx={{ fontSize: 13 }}>
            {judging ? 'The challenge has ended; the winner is being picked.' : (leader ?? 'Log every day to win.')}
            {!judging && leader ? ' Log every day to catch up.' : ''}
          </Typography>
        </>
      )}
    </Box>
  );
}
