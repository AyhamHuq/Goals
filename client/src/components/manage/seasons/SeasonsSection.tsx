import React, { useState } from 'react';
import {
  Box,
  Button,
  ButtonBase,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Skeleton,
  Typography,
} from '@mui/material';
import { useCreateSeason, useDeleteSeason, useSeasons, useUpdateSeason } from '../../../hooks/useSeasons';
import type { SeasonInput } from '../../../api/seasons';
import type { SeasonSummary } from '../../../types';
import { CARD_SX, COLORS, FONTS } from '../../../theme/tokens';
import { formatShortDate } from '../../../utils/dates';
import { localToday } from '../../../utils/goalMonth';
import { goalLength } from '../../../utils/goalPlan';
import { suggestedRamadan } from '../../../utils/seasons';
import { Field, FieldError, TextInput } from '../../goals/fields';
import { InitialAvatar, Pill } from '../../shared/ui';
import { CalendarIcon, MoonIcon, PlusIcon } from '../../shell/icons';
import { useIsDesktop } from '../../shell/shell';
import { useToast } from '../../Toast';
import { errorMessage } from '../errorMessage';
import { plural } from '../format';

const SEASON_CARD_SX = { ...CARD_SX, p: 2.5, display: 'flex', flexDirection: 'column', gap: 1.75, minWidth: 0 } as const;

/** Seasons whose days the moon decides. */
const BY_THE_MOON = /ramadan|eid|hajj/i;

const rangeText = (start: string, end: string) => `${formatShortDate(start)} to ${formatShortDate(end)}`;

function datesProblem(start: string, end: string): string | undefined {
  if (!start || !end) return 'Choose a first and a last day.';
  if (end < start) return 'The last day is before the first day.';
  if (goalLength({ start_date: start, end_date: end }) > 366) return 'A season can run for at most 366 days.';
  return undefined;
}

function SeasonIcon({ name, size = 40 }: { name: string; size?: number }) {
  const Icon = BY_THE_MOON.test(name) ? MoonIcon : CalendarIcon;
  return (
    <Box
      component="span"
      aria-hidden="true"
      sx={{ width: size, height: size, flexShrink: 0, borderRadius: '13px', bgcolor: COLORS.info.bg, color: COLORS.info.fg, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
    >
      <Icon size={22} />
    </Box>
  );
}

function DateFields({
  start,
  end,
  onStart,
  onEnd,
}: {
  start: string;
  end: string;
  onStart: (day: string) => void;
  onEnd: (day: string) => void;
}) {
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 1.25 }}>
      <Field label="First day">
        <TextInput type="date" value={start} onChange={(e) => onStart(e.target.value)} sx={{ width: '100%' }} />
      </Field>
      <Field label="Last day">
        <TextInput type="date" value={end} min={start} onChange={(e) => onEnd(e.target.value)} sx={{ width: '100%' }} />
      </Field>
    </Box>
  );
}

/** One season: its dates to adjust (moving its goals) and Remove. */
function SeasonCard({ season, today }: { season: SeasonSummary; today: string }) {
  const { showToast } = useToast();
  const update = useUpdateSeason();
  const remove = useDeleteSeason();
  const [start, setStart] = useState(season.start_date);
  const [end, setEnd] = useState(season.end_date);
  const [error, setError] = useState<string>();
  const [confirming, setConfirming] = useState(false);

  const { name, goal_count: count } = season;
  const state = season.start_date > today ? 'Coming up' : season.end_date < today ? 'Ended' : 'On now';
  const changed = start !== season.start_date || end !== season.end_date;
  const complete = !!start && !!end && end >= start;

  const save = async () => {
    const problem = datesProblem(start, end);
    setError(problem);
    if (problem) return;
    try {
      const { moved } = await update.mutateAsync({ id: season.id, season: { name, start_date: start, end_date: end } });
      showToast({ message: moved > 0 ? `${name} saved. ${plural(moved, 'goal')} moved.` : `${name} saved.` });
    } catch (err) {
      setError(errorMessage(err, 'Could not save the season.'));
    }
  };

  const confirmRemove = async () => {
    setConfirming(false);
    try {
      await remove.mutateAsync(season.id);
      showToast({ message: `${name} removed` });
    } catch (err) {
      setError(errorMessage(err, 'Could not remove the season.'));
    }
  };

  return (
    <Box component="section" aria-label={name} sx={SEASON_CARD_SX}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
        <SeasonIcon name={name} />
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography component="h2" sx={{ fontSize: 17, fontWeight: 600, overflowWrap: 'anywhere' }}>{name}</Typography>
          <Typography sx={{ fontSize: 13, color: COLORS.muted }}>
            {complete ? `${rangeText(start, end)} · ${plural(goalLength({ start_date: start, end_date: end }), 'day')}` : 'Choose the dates'}
          </Typography>
        </Box>
        <Pill bg={state === 'Ended' ? COLORS.segBg : COLORS.info.bg} fg={state === 'Ended' ? COLORS.muted : COLORS.info.fg}>
          {state}
        </Pill>
      </Box>

      <DateFields start={start} end={end} onStart={setStart} onEnd={setEnd} />
      <Typography sx={{ fontSize: 13, color: COLORS.muted, lineHeight: 1.45 }}>
        {BY_THE_MOON.test(name) && 'Moon sighting can shift these by a day. '}
        When you save, every goal using this season moves with it.
      </Typography>

      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
        {season.people.length > 0 && (
          <Box component="span" sx={{ display: 'flex', '& > * + *': { ml: -1 } }}>
            {season.people.map((p) => (
              <InitialAvatar key={p.id} name={p.display_name} color={p.avatar_color} size={30} ring />
            ))}
          </Box>
        )}
        <Typography sx={{ fontSize: 13, fontWeight: 500, color: COLORS.muted }}>
          {count === 0 ? 'No goals use this season yet' : `${plural(count, 'goal')} ${count === 1 ? 'uses' : 'use'} this season`}
        </Typography>
      </Box>

      <FieldError>{error}</FieldError>
      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
        <Button variant="contained" size="large" disabled={update.isPending} onClick={() => void save()}>
          {changed && count > 0 ? `Save and move ${plural(count, 'goal')}` : 'Save'}
        </Button>
        <Button variant="outlined" size="large" disabled={remove.isPending} onClick={() => setConfirming(true)}>
          Remove
        </Button>
      </Box>

      <Dialog open={confirming} onClose={() => setConfirming(false)}>
        <DialogTitle>Remove {name}?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            {count === 0 ? 'No goals use it.' : `${plural(count, 'goal')} ${count === 1 ? 'keeps its' : 'keep their'} dates.`}
          </DialogContentText>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button variant="outlined" onClick={() => setConfirming(false)}>Cancel</Button>
          <Button variant="contained" onClick={() => void confirmRemove()}>Remove</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}

const EMPTY: SeasonInput = { name: '', start_date: '', end_date: '' };

/** The next Ramadan in one tap, or a season the admin names. */
function AddSeason({ seasons, today }: { seasons: SeasonSummary[]; today: string }) {
  const create = useCreateSeason();
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState<string>();
  const [added, setAdded] = useState<string>();
  const suggestion = added ? null : suggestedRamadan(today, seasons);

  const add = async (season: SeasonInput): Promise<boolean> => {
    setError(undefined);
    try {
      await create.mutateAsync(season);
      setAdded(season.name);
      return true;
    } catch (err) {
      setError(errorMessage(err, 'Could not add the season.'));
      return false;
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = form.name.trim();
    const problem = name ? datesProblem(form.start_date, form.end_date) : 'Name the season.';
    setError(problem);
    if (!problem && (await add({ ...form, name }))) setForm(EMPTY);
  };

  const patch = (next: Partial<SeasonInput>) => setForm((f) => ({ ...f, ...next }));

  return (
    <Box component="section" aria-label="Add a season" sx={SEASON_CARD_SX}>
      <Box>
        <Typography component="h2" sx={{ fontSize: 17, fontWeight: 600 }}>Add a season</Typography>
        <Typography sx={{ fontSize: 13, color: COLORS.muted }}>Everyone can pick it when they set a goal.</Typography>
      </Box>

      {suggestion && (
        <ButtonBase
          onClick={() => void add(suggestion)}
          disabled={create.isPending}
          sx={{ width: '100%', minHeight: 60, py: 1, pl: 1.5, pr: 2, border: `1px solid ${COLORS.control}`, borderRadius: '16px', display: 'flex', alignItems: 'center', gap: 1.5, textAlign: 'left', color: COLORS.ink, fontFamily: FONTS.body, '&.Mui-focusVisible': { outline: `2px solid ${COLORS.ink}`, outlineOffset: 2 } }}
        >
          <SeasonIcon name={suggestion.name} size={36} />
          <Box component="span" sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
            <Box component="span" sx={{ fontSize: 15, fontWeight: 600 }}>{suggestion.name}</Box>
            <Box component="span" sx={{ fontSize: 13, color: COLORS.muted }}>
              {rangeText(suggestion.start_date, suggestion.end_date)}, worked out for you
            </Box>
          </Box>
          <PlusIcon size={18} />
        </ButtonBase>
      )}
      {added && (
        <Typography role="status" sx={{ p: '12px 14px', borderRadius: '14px', bgcolor: COLORS.successTint.bg, color: COLORS.successTint.fg, fontSize: 14, fontWeight: 600 }}>
          {added} added
        </Typography>
      )}

      <Box component="form" noValidate onSubmit={(e: React.FormEvent) => void submit(e)} sx={{ display: 'flex', flexDirection: 'column', gap: 1.75 }}>
        <Field label="Or name your own">
          <TextInput value={form.name} maxLength={60} placeholder="e.g. Summer break" onChange={(e) => patch({ name: e.target.value })} />
        </Field>
        <DateFields
          start={form.start_date}
          end={form.end_date}
          onStart={(start_date) => patch({ start_date })}
          onEnd={(end_date) => patch({ end_date })}
        />
        <FieldError>{error}</FieldError>
        <Button type="submit" variant="outlined" size="large" fullWidth disabled={create.isPending}>
          Add season
        </Button>
      </Box>
    </Box>
  );
}

/** Manage group → Seasons: stretches of days everyone can put a goal on, like Ramadan. */
export default function SeasonsSection() {
  const { data: seasons, isError } = useSeasons();
  const isDesktop = useIsDesktop();
  const today = localToday();

  if (isError) {
    return <Typography sx={{ py: 4, textAlign: 'center', color: COLORS.pace.behind, fontWeight: 600 }}>Could not load the seasons.</Typography>;
  }
  if (!seasons) return <Skeleton variant="rounded" height={280} sx={{ borderRadius: '20px' }} />;

  const card = (s: SeasonSummary) => (
    // Saved dates remount the card, so its fields start from them again
    <SeasonCard key={`${s.id}:${s.start_date}:${s.end_date}`} season={s} today={today} />
  );
  const ended = seasons.filter((s) => s.end_date < today).reverse();

  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: isDesktop ? 'repeat(2, minmax(0, 1fr))' : 'minmax(0, 1fr)', gap: isDesktop ? 2.5 : 1.75, alignItems: 'start' }}>
      {seasons.filter((s) => s.end_date >= today).map(card)}
      <AddSeason seasons={seasons} today={today} />
      {ended.map(card)}
    </Box>
  );
}
