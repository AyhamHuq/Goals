import React, { useState } from 'react';
import { format, formatDistanceToNowStrict, parseISO } from 'date-fns';
import {
  Alert,
  Box,
  Button,
  ButtonBase,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  InputAdornment,
  TextField,
  Typography,
} from '@mui/material';
import { useToast } from '../../Toast';
import {
  useCancelChallenge,
  useChallengeHistory,
  useConfirmWinner,
  useCurrentChallenge,
  useSetLeader,
  useStartChallenge,
} from '../../../hooks/useManage';
import type { ChallengeHistoryItem, ManageChallenge, Standing } from '../../../api/manage';
import { CARD_SX, COLORS, SECTION_LABEL_SX } from '../../../theme/tokens';
import { InitialAvatar } from '../../shared/ui';
import { useIsDesktop } from '../../shell/shell';
import { errorMessage } from '../errorMessage';
import { plural } from '../format';

const DURATIONS = [7, 14, 21] as const;
const day = (d: string) => format(parseISO(d.slice(0, 10)), 'MMM d');
const prizeOf = (name: string | null, amount: string | null) =>
  name ? `${amount ? `$${amount} ` : ''}${name} gift card` : 'Gift card';

function goalsLine(s: Standing): string {
  if (s.goals.length === 0) return 'No goals this month';
  const titles = s.goals.slice(0, 2).map((g) => g.title).join(', ');
  return `${plural(s.goals.length, 'goal')} · ${titles}${s.goals.length > 2 ? '…' : ''}`;
}

function LeaderChip() {
  return (
    <Box component="span" sx={{ height: 30, px: 1.5, borderRadius: '15px', bgcolor: COLORS.challenge.bg, color: COLORS.challenge.icon, fontSize: 12, fontWeight: 600, display: 'inline-flex', alignItems: 'center' }}>
      Leader
    </Box>
  );
}

/** Everyone in the group with how they are doing; the admin picks the leader (or winner) from it. */
function Standings({
  standings,
  desktop,
  mode,
  picked,
  onPick,
  busy,
}: {
  standings: Standing[];
  desktop: boolean;
  mode: 'leader' | 'winner';
  picked: string | null;
  onPick: (userId: string) => void;
  busy: boolean;
}) {
  if (desktop) {
    const cell = { py: 1.25, px: 0, fontSize: 14, textAlign: 'left' as const };
    return (
      <Box sx={{ overflowX: 'auto' }}>
        <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse', minWidth: 560 }}>
          <thead>
            <Box component="tr" sx={{ color: COLORS.muted, '& th': { ...cell, fontSize: 12, fontWeight: 600 } }}>
              <th>Player</th>
              <th>Consistency</th>
              <th>Goals</th>
              <th>Progress</th>
              <th><Box component="span" sx={{ position: 'absolute', left: -9999 }}>{mode === 'leader' ? 'Leader' : 'Winner'}</Box></th>
            </Box>
          </thead>
          <tbody>
            {standings.map((s) => (
              <Box component="tr" key={s.user_id} sx={{ borderTop: `1px solid ${COLORS.divider}`, bgcolor: (mode === 'winner' ? picked === s.user_id : s.is_leader) ? '#FBF8F2' : 'transparent', '& td': cell }}>
                <td>
                  <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 1.25, fontWeight: 600 }}>
                    <InitialAvatar name={s.display_name} color={s.avatar_color} size={30} />
                    {s.display_name}
                  </Box>
                </td>
                <td>{s.days_closed} of {s.days_so_far} days</td>
                <Box component="td" sx={{ color: '#5E584F' }}>{goalsLine(s)}</Box>
                <td>
                  <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 1 }}>
                    <Box component="span" sx={{ width: 64, height: 6, borderRadius: '3px', bgcolor: COLORS.track, overflow: 'hidden', display: 'inline-block' }}>
                      <Box component="span" sx={{ display: 'block', height: '100%', width: `${s.progress}%`, bgcolor: COLORS.ink }} />
                    </Box>
                    {Math.round(s.progress)}%
                  </Box>
                </td>
                <Box component="td" sx={{ textAlign: 'right !important' }}>
                  <StandingAction s={s} mode={mode} picked={picked} onPick={onPick} busy={busy} />
                </Box>
              </Box>
            ))}
          </tbody>
        </Box>
      </Box>
    );
  }

  return (
    <Box component="ul" sx={{ ...CARD_SX, borderRadius: '18px', listStyle: 'none', m: 0, p: 0, '& > li + li': { borderTop: `1px solid ${COLORS.divider}` } }}>
      {standings.map((s) => (
        <Box key={s.user_id} component="li" sx={{ display: 'flex', alignItems: 'center', gap: 1.5, py: 1.5, px: 1.75 }}>
          <InitialAvatar name={s.display_name} color={s.avatar_color} size={34} />
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography sx={{ fontSize: 15, fontWeight: 600 }}>{s.display_name}</Typography>
            <Typography sx={{ fontSize: 12, color: COLORS.muted }}>
              {s.days_closed} of {s.days_so_far} days · {plural(s.goals.length, 'goal')} · {Math.round(s.progress)}%
            </Typography>
          </Box>
          <StandingAction s={s} mode={mode} picked={picked} onPick={onPick} busy={busy} />
        </Box>
      ))}
    </Box>
  );
}

function StandingAction({
  s,
  mode,
  picked,
  onPick,
  busy,
}: {
  s: Standing;
  mode: 'leader' | 'winner';
  picked: string | null;
  onPick: (userId: string) => void;
  busy: boolean;
}) {
  if (mode === 'leader') {
    return s.is_leader ? (
      <LeaderChip />
    ) : (
      <Button size="small" variant="outlined" disabled={busy} onClick={() => onPick(s.user_id)} aria-label={`Make ${s.display_name} the leader`}>
        Make leader
      </Button>
    );
  }
  const selected = picked === s.user_id;
  return (
    <Button
      size="small"
      variant={selected ? 'contained' : 'outlined'}
      aria-pressed={selected}
      disabled={busy}
      onClick={() => onPick(s.user_id)}
      aria-label={`Pick ${s.display_name} as the winner`}
    >
      {selected ? 'Winner' : 'Pick'}
    </Button>
  );
}

/** The running (or just ended) challenge: set the leader, or confirm the winner. */
function CurrentChallenge({ challenge, standings, desktop }: { challenge: ManageChallenge; standings: Standing[]; desktop: boolean }) {
  const { showToast } = useToast();
  const setLeader = useSetLeader();
  const confirmWinner = useConfirmWinner();
  const cancel = useCancelChallenge();
  const [picked, setPicked] = useState<string | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const judging = challenge.status === 'judging';
  const winnerId = picked ?? challenge.leader_id ?? standings[0]?.user_id ?? null;
  const winner = standings.find((s) => s.user_id === winnerId);
  const busy = setLeader.isPending || confirmWinner.isPending || cancel.isPending;

  const run = async (action: () => Promise<unknown>, done: string, fallback: string) => {
    setError(null);
    try {
      await action();
      showToast({ message: done });
    } catch (err) {
      setError(errorMessage(err, fallback));
    }
  };

  const setBy = challenge.leader_set_at
    ? `set ${formatDistanceToNowStrict(new Date(challenge.leader_set_at), { addSuffix: true })}${challenge.leader_set_by_name ? ` by ${challenge.leader_set_by_name}` : ''}`
    : null;

  return (
    <Box component="section" aria-label={judging ? 'Pick the winner' : 'Challenge in progress'} sx={{ ...CARD_SX, borderRadius: desktop ? '22px' : '18px', p: desktop ? 2.75 : 1.75, display: 'flex', flexDirection: 'column', gap: 2, flex: desktop ? '3 1 480px' : undefined, minWidth: 0, ...(judging || !desktop ? {} : {}) }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 2, flexWrap: 'wrap' }}>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
          <Box component="span" sx={{ alignSelf: 'flex-start', height: 24, px: 1.25, borderRadius: '12px', fontSize: 12, fontWeight: 600, display: 'inline-flex', alignItems: 'center', bgcolor: judging ? COLORS.challenge.bg : COLORS.successTint.bg, color: judging ? COLORS.challenge.icon : COLORS.successTint.fg }}>
            {judging ? 'Ended · needs a winner' : `In progress · ${plural(challenge.days_remaining, 'day')} left`}
          </Box>
          <Typography component="h2" sx={{ fontSize: desktop ? 22 : 20, fontWeight: 600 }}>
            {judging ? 'Pick the winner' : 'Set the current leader'}
          </Typography>
          <Typography sx={{ fontSize: 14, color: COLORS.muted }}>
            {prizeOf(challenge.gift_card_name, challenge.gift_card_amount)} · {day(challenge.start_date)} to {day(challenge.end_date)} ({plural(challenge.total_days, 'day')})
          </Typography>
        </Box>
        {!judging && (
          <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: desktop ? 'flex-end' : 'flex-start', gap: '2px' }}>
            <Typography component="span" sx={{ fontSize: 12, fontWeight: 600, color: COLORS.muted }}>Current leader</Typography>
            <Typography component="span" sx={{ fontSize: 16, fontWeight: 600 }}>{challenge.leader_name ?? 'Not picked yet'}</Typography>
            {setBy && <Typography component="span" sx={{ fontSize: 12, color: COLORS.muted }}>{setBy}</Typography>}
          </Box>
        )}
      </Box>

      <Box sx={{ p: '12px 14px', borderRadius: '14px', bgcolor: '#F0EEE8', fontSize: 13, lineHeight: 1.45 }}>
        {judging ? (
          <>The challenge has ended. {winner ? `${winner.display_name} is selected.` : ''} You can confirm them or pick someone else.</>
        ) : (
          <>
            You decide who leads, weighing <b>consistency</b>, <b>how hard their goals are</b> and <b>progress</b>. These numbers help; they don&apos;t decide. Everyone sees the leader on the challenge banner.
          </>
        )}
      </Box>

      <Standings
        standings={standings}
        desktop={desktop}
        mode={judging ? 'winner' : 'leader'}
        picked={judging ? winnerId : null}
        busy={busy}
        onPick={(userId) => {
          if (judging) setPicked(userId);
          else void run(() => setLeader.mutateAsync({ challengeId: challenge.id, userId }), 'Leader updated', 'Could not set the leader.');
        }}
      />

      {error && <Alert severity="error" role="alert">{error}</Alert>}

      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
        <Button color="error" disabled={busy} onClick={() => setConfirmCancel(true)} sx={{ color: '#A3330B' }}>
          Cancel challenge
        </Button>
        {judging ? (
          <Button
            variant="contained"
            disabled={busy || !winner}
            onClick={() => winner && void run(() => confirmWinner.mutateAsync({ challengeId: challenge.id, userId: winner.user_id }), `${winner.display_name} is the winner`, 'Could not confirm the winner.')}
          >
            {winner ? `Confirm ${winner.display_name} as winner` : 'Confirm winner'}
          </Button>
        ) : (
          <Typography sx={{ fontSize: 13, color: COLORS.muted }}>
            When it ends on {day(challenge.end_date)}, you confirm the leader as winner or pick someone else.
          </Typography>
        )}
      </Box>

      <Dialog open={confirmCancel} onClose={() => setConfirmCancel(false)}>
        <DialogTitle>Cancel this challenge?</DialogTitle>
        <DialogContent>
          <DialogContentText>Nobody wins, and the challenge banner disappears for everyone.</DialogContentText>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button variant="outlined" onClick={() => setConfirmCancel(false)}>Keep it</Button>
          <Button
            variant="contained"
            onClick={() => {
              setConfirmCancel(false);
              void run(() => cancel.mutateAsync(challenge.id), 'Challenge cancelled', 'Could not cancel the challenge.');
            }}
          >
            Cancel challenge
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}

/** Gift card, amount and length; disabled while another challenge is running. */
function StartForm({ locked, desktop }: { locked: boolean; desktop: boolean }) {
  const { showToast } = useToast();
  const start = useStartChallenge();
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('25');
  const [length, setLength] = useState<number | 'custom'>(14);
  const [custom, setCustom] = useState('10');
  const [error, setError] = useState<string | null>(null);

  const days = length === 'custom' ? Number(custom) : length;
  const amountOk = amount === '' || /^\d{1,6}(\.\d{1,2})?$/.test(amount);
  const valid = name.trim().length > 0 && amountOk && Number.isInteger(days) && days >= 1 && days <= 365;
  const today = new Date();
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate() + (valid ? days : 14) - 1);

  const submit = async () => {
    setError(null);
    try {
      await start.mutateAsync({ gift_card_name: name.trim(), gift_card_amount: amount === '' ? undefined : amount, duration_days: days });
      showToast({ message: 'Challenge started' });
      setName('');
    } catch (err) {
      setError(errorMessage(err, 'Could not start the challenge.'));
    }
  };

  return (
    <Box component="form" aria-label="Start a challenge" onSubmit={(e) => { e.preventDefault(); if (valid && !locked) void submit(); }} sx={{ ...CARD_SX, borderRadius: desktop ? '22px' : '18px', p: desktop ? 2.5 : 1.75, display: 'flex', flexDirection: 'column', gap: 1.75 }}>
      <Box>
        <Typography component="h2" sx={{ fontSize: 17, fontWeight: 600 }}>{locked ? 'Start the next challenge' : 'Start a challenge'}</Typography>
        <Typography sx={{ fontSize: 13, color: COLORS.muted }}>
          {locked ? 'Available after the current challenge ends and you confirm a winner.' : 'Everyone in the group takes part.'}
        </Typography>
      </Box>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 2fr) minmax(0, 1fr)', gap: 1.25 }}>
        <TextField label="Gift card" placeholder="e.g. a coffee shop" value={name} onChange={(e) => setName(e.target.value)} disabled={locked} inputProps={{ maxLength: 200 }} />
        <TextField
          label="Amount"
          value={amount}
          onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))}
          disabled={locked}
          error={!amountOk}
          inputProps={{ inputMode: 'decimal' }}
          InputProps={{ startAdornment: <InputAdornment position="start">$</InputAdornment> }}
        />
      </Box>
      <Box component="fieldset" sx={{ border: 'none', m: 0, p: 0 }}>
        <Box component="legend" sx={{ fontSize: 13, fontWeight: 600, p: 0, mb: 1 }}>How long</Box>
        <Box role="radiogroup" aria-label="How long" sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 0.75 }}>
          {[...DURATIONS, 'custom' as const].map((d) => {
            const selected = length === d;
            return (
              <ButtonBase
                key={d}
                role="radio"
                aria-checked={selected}
                disabled={locked}
                onClick={() => setLength(d)}
                sx={{ height: 44, borderRadius: '14px', border: selected ? `2px solid ${COLORS.ink}` : `1px solid ${COLORS.control}`, bgcolor: COLORS.surface, fontSize: 14, fontWeight: 600, opacity: locked ? 0.5 : 1 }}
              >
                {d === 'custom' ? 'Custom' : `${d} days`}
              </ButtonBase>
            );
          })}
        </Box>
        {length === 'custom' && (
          <TextField size="small" label="Days" value={custom} onChange={(e) => setCustom(e.target.value.replace(/\D/g, ''))} disabled={locked} sx={{ mt: 1.25, width: 120 }} inputProps={{ inputMode: 'numeric' }} />
        )}
        <Typography sx={{ mt: 0.75, fontSize: 12, color: COLORS.muted }}>
          Starts today, {format(today, 'MMM d')}, and ends {format(end, 'MMM d')}.
        </Typography>
      </Box>
      {!locked && (
        <Box sx={{ ...{ bgcolor: COLORS.challenge.bg, border: `1px solid ${COLORS.challenge.border}` }, borderRadius: '18px', p: 1.75, display: 'flex', flexDirection: 'column', gap: 0.75 }}>
          <Typography component="span" sx={{ fontSize: 12, fontWeight: 600, color: COLORS.muted, textTransform: 'uppercase', letterSpacing: '0.06em' }}>What everyone will see</Typography>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <Typography component="span" sx={{ fontSize: 15, fontWeight: 600 }}>{prizeOf(name.trim() || null, amount || null)} challenge</Typography>
            <Typography component="span" sx={{ fontSize: 13, color: COLORS.challenge.label, fontWeight: 600 }}>{valid ? plural(days, 'day') : '–'} left</Typography>
          </Box>
          <Typography sx={{ fontSize: 13, color: '#5E584F' }}>
            The leader is picked for consistency, goal difficulty and progress. Everyone gets a notification when it starts.
          </Typography>
        </Box>
      )}
      {error && <Alert severity="error" role="alert">{error}</Alert>}
      <Button type="submit" variant="contained" disabled={locked || !valid || start.isPending}>
        Start challenge
      </Button>
    </Box>
  );
}

function PastChallenges({ items }: { items: ChallengeHistoryItem[] }) {
  if (items.length === 0) return null;
  return (
    <Box component="section" aria-label="Past challenges" sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
      <Typography component="h2" sx={{ ...SECTION_LABEL_SX, mx: 0.5 }}>Past challenges</Typography>
      <Box component="ul" sx={{ ...CARD_SX, borderRadius: '18px', listStyle: 'none', m: 0, p: 0, '& > li + li': { borderTop: `1px solid ${COLORS.divider}` } }}>
        {items.map((c) => (
          <Box key={c.id} component="li" sx={{ display: 'flex', alignItems: 'center', gap: 1.25, py: 1.5, px: 1.75 }}>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography sx={{ fontSize: 14, fontWeight: 600 }}>{day(c.start_date)} to {day(c.end_date)}</Typography>
              <Typography sx={{ fontSize: 12, color: COLORS.muted }}>{prizeOf(c.gift_card_name, c.gift_card_amount)} · {plural(c.players, 'player')}</Typography>
            </Box>
            <Typography component="span" sx={{ fontSize: 13, fontWeight: 600 }}>
              {c.status === 'completed' ? (c.winner_name ? `${c.winner_name} won` : 'Completed') : 'Cancelled'}
            </Typography>
          </Box>
        ))}
      </Box>
    </Box>
  );
}

/** Manage group → Challenges: start one, set the leader while it runs, confirm the winner at the end. */
export default function ChallengesSection() {
  const desktop = useIsDesktop();
  const current = useCurrentChallenge();
  const history = useChallengeHistory();

  if (current.isLoading) return <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}><CircularProgress /></Box>;
  if (current.isError || !current.data) return <Alert severity="error">Could not load the challenge. Please try again.</Alert>;

  const { challenge, standings } = current.data;
  const past = <PastChallenges items={history.data ?? []} />;

  if (desktop) {
    return (
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2.5, alignItems: 'flex-start' }}>
        {challenge && <CurrentChallenge challenge={challenge} standings={standings} desktop />}
        <Box sx={{ flex: '2 1 320px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2.5 }}>
          <StartForm locked={challenge !== null} desktop />
          {past}
        </Box>
      </Box>
    );
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.25 }}>
      {challenge ? <CurrentChallenge challenge={challenge} standings={standings} desktop={false} /> : <StartForm locked={false} desktop={false} />}
      {past}
    </Box>
  );
}
