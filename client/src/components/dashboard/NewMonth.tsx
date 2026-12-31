import React, { useMemo, useState } from 'react';
import axios from 'axios';
import { Box, Button, ButtonBase, CircularProgress, TextField, Typography } from '@mui/material';
import { format, parseISO } from 'date-fns';
import type { GoalWithProgress } from '../../types';
import { useCarryOver } from '../../hooks/useGoals';
import { useGroupDashboard } from '../../hooks/useDashboard';
import { CARD_SX, COLORS, FONTS, SECTION_LABEL_SX } from '../../theme/tokens';
import { getFrequencyLabel } from '../../utils/frequency';
import { monthResult, previousPeriodKey, setTheirsLine, suggestCarryOver } from '../../utils/newMonth';
import { isCarryable } from '../../utils/goalMonth';
import { Figure } from '../shared/ui';
import { useToast } from '../Toast';
import { CheckIcon, PlusIcon } from '../shell/icons';

interface NewMonthProps {
  userId: string;
  groupId: string;
  /** The month being set up, YYYY-MM */
  periodKey: string;
  /** Today, YYYY-MM-DD */
  day: string;
  /** All of last month's active goals (for the result) */
  lastMonthGoals: GoalWithProgress[];
  /** The ones that can be carried over (no goal of that type in this month yet) */
  candidates: GoalWithProgress[];
  /** Candidate id -> the longer goal of its type already running: left out unless ticked */
  covered?: Record<string, string>;
  onAddGoal: () => void;
  onDismiss: () => void;
  /** The carry-over went through */
  onDone?: () => void;
}

interface RowEdit {
  included?: boolean;
  target?: number;
}

const NONE: Record<string, string> = {};

const HINT_COLOR = { up: COLORS.pace.on, down: COLORS.pace.close, same: COLORS.muted } as const;

/** The server's own message for a failed call, or a fallback. */
function errorMessage(err: unknown): string {
  if (axios.isAxiosError(err) && typeof err.response?.data?.error === 'string') return err.response.data.error;
  return "Couldn't set up the new month. Try again.";
}

/**
 * Shown on Today in the first week of a month the member has no goals for yet: how last month
 * went, last month's goals with suggested targets (untick one to leave it out, Edit to change
 * its target) and the button that creates them. Dismissible for the month.
 */
export default function NewMonth({
  userId,
  groupId,
  periodKey,
  day,
  lastMonthGoals,
  candidates,
  covered = NONE,
  onAddGoal,
  onDismiss,
  onDone,
}: NewMonthProps) {
  const carryOver = useCarryOver();
  const { showToast } = useToast();
  const [edits, setEdits] = useState<Record<string, RowEdit>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [draftError, setDraftError] = useState(false);

  const month = format(parseISO(`${periodKey}-01`), 'MMMM');
  const lastMonth = format(parseISO(`${previousPeriodKey(periodKey)}-01`), 'MMMM');
  const result = monthResult(lastMonthGoals);

  const rows = useMemo(
    () =>
      candidates.map((goal) => {
        const suggestion = suggestCarryOver(goal, lastMonth);
        const edit = edits[goal.id] ?? {};
        const target = edit.target ?? suggestion.target;
        const edited = edit.target !== undefined && edit.target !== suggestion.target;
        const included = edit.included ?? !covered[goal.id];
        return {
          goal,
          target,
          included,
          hint: !included && covered[goal.id] ? `Already covered by “${covered[goal.id]}”` : edited ? 'Your target' : suggestion.hint,
          kind: edited || !included ? ('same' as const) : suggestion.kind,
        };
      }),
    [candidates, covered, edits, lastMonth],
  );
  const picked = rows.filter((r) => r.included);

  // Only names of people who have set theirs: nobody is ever named for not having
  const group = useGroupDashboard(groupId, periodKey, day);
  const names = (group.data?.users ?? [])
    .filter((u) => u.user.id !== userId && u.goals.some(isCarryable))
    .map((u) => u.user.display_name);
  const theirs = setTheirsLine(names);

  const startEdit = (id: string, target: number) => {
    setEditingId(id);
    setDraft(String(target));
    setDraftError(false);
  };
  const saveEdit = (id: string) => {
    const value = Number(draft);
    if (!Number.isFinite(value) || value <= 0) {
      setDraftError(true);
      return;
    }
    setEdits((e) => ({ ...e, [id]: { ...e[id], target: value } }));
    setEditingId(null);
  };

  const start = () => {
    carryOver.mutate(
      picked.map((r) => ({ from_goal_id: r.goal.id, target_value: r.target })),
      {
        onSuccess: () => {
          showToast({ message: `${month} goals are set` });
          onDone?.();
        },
        onError: (err) => showToast({ message: errorMessage(err), severity: 'error' }),
      },
    );
  };

  return (
    <Box sx={{ maxWidth: 560, mx: 'auto', display: 'flex', flexDirection: 'column', gap: 2.5, pt: { xs: 1.5, md: 4 }, pb: 3 }}>
      <Box component="header" sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        <Typography component="span" sx={{ fontSize: 13, fontWeight: 600, color: COLORS.muted }}>
          {format(parseISO(day), 'EEEE, MMMM d')}
        </Typography>
        <Typography component="h1" sx={{ m: 0, fontFamily: FONTS.display, fontSize: 30, fontWeight: 600, letterSpacing: '-0.02em', lineHeight: 1.15, color: COLORS.ink }}>
          New month. Set {month}&apos;s goals.
        </Typography>
      </Box>

      <Box sx={{ bgcolor: COLORS.heroBg, borderRadius: '18px', p: 1.75, display: 'flex', alignItems: 'center', gap: 1.75 }}>
        <Figure size={34} color={COLORS.ink} sx={{ flexShrink: 0, whiteSpace: 'nowrap' }}>
          {result.done}
          <Box component="span" sx={{ fontSize: 18, color: COLORS.muted }}>
            {' '}
            of {result.total}
          </Box>
        </Figure>
        <Typography sx={{ fontSize: 14, lineHeight: 1.45, color: COLORS.ink }}>
          {lastMonth} goals done. {result.summary}
        </Typography>
      </Box>

      <Box data-tour="new-month" sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
        <Box component="section" aria-label="Carry over" sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
          <Typography component="h2" sx={{ ...SECTION_LABEL_SX, mx: 0.5 }}>
            Carry over from {lastMonth}
          </Typography>
          <Box component="ul" sx={{ ...CARD_SX, borderRadius: '18px', listStyle: 'none', m: 0, p: 0 }}>
            {rows.map((row, i) => {
              const editing = editingId === row.goal.id;
              const name = row.goal.title || row.goal.category?.name || 'Goal';
              return (
                <Box
                  component="li"
                  key={row.goal.id}
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 1.5,
                    px: 1.75,
                    py: 1.5,
                    borderBottom: i === rows.length - 1 ? 'none' : `1px solid ${COLORS.divider}`,
                  }}
                >
                  <ButtonBase
                    role="checkbox"
                    aria-checked={row.included}
                    aria-label={`Carry over ${name}`}
                    onClick={() => setEdits((e) => ({ ...e, [row.goal.id]: { ...e[row.goal.id], included: !row.included } }))}
                    sx={{
                      width: 24,
                      height: 24,
                      flexShrink: 0,
                      borderRadius: '7px',
                      color: '#FFFFFF',
                      bgcolor: row.included ? COLORS.ink : 'transparent',
                      border: row.included ? 'none' : `1.5px solid ${COLORS.control}`,
                      '&.Mui-focusVisible': { outline: `2px solid ${COLORS.ink}`, outlineOffset: 2 },
                    }}
                  >
                    {row.included && <CheckIcon size={14} />}
                  </ButtonBase>
                  <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '2px', '& > :not([data-hint])': { opacity: row.included ? 1 : 0.55 } }}>
                    <Typography component="span" sx={{ fontSize: 15, fontWeight: 600, color: COLORS.ink }}>
                      {name}
                    </Typography>
                    {editing ? (
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 0.5 }}>
                        <TextField
                          size="small"
                          type="number"
                          value={draft}
                          error={draftError}
                          onChange={(e) => {
                            setDraft(e.target.value);
                            setDraftError(false);
                          }}
                          onKeyDown={(e) => e.key === 'Enter' && saveEdit(row.goal.id)}
                          inputProps={{ 'aria-label': `Target for ${name}`, min: 0, step: 'any', inputMode: 'decimal' }}
                          helperText={draftError ? 'Enter a number above 0' : undefined}
                          sx={{ width: 110 }}
                        />
                        <Typography component="span" sx={{ fontSize: 13, color: COLORS.muted }}>
                          {getFrequencyLabel(row.goal.frequency_type, 0, row.goal.unit).replace(/^0 /, '')}
                        </Typography>
                      </Box>
                    ) : (
                      <>
                        <Typography component="span" sx={{ fontSize: 13, color: COLORS.ink }}>
                          {getFrequencyLabel(row.goal.frequency_type, row.target, row.goal.unit)}
                        </Typography>
                        <Typography component="span" data-hint sx={{ fontSize: 12, color: HINT_COLOR[row.kind] }}>
                          {row.hint}
                        </Typography>
                      </>
                    )}
                  </Box>
                  {editing ? (
                    <Button size="small" variant="contained" onClick={() => saveEdit(row.goal.id)} sx={{ height: 32 }}>
                      Done
                    </Button>
                  ) : (
                    <Button
                      size="small"
                      variant="outlined"
                      aria-label={`Edit target for ${name}`}
                      onClick={() => startEdit(row.goal.id, row.target)}
                      sx={{ height: 32, minWidth: 0, px: 1.25 }}
                    >
                      Edit
                    </Button>
                  )}
                </Box>
              );
            })}
          </Box>
        </Box>

        <Button variant="outlined" startIcon={<PlusIcon size={16} />} onClick={onAddGoal} sx={{ height: 44, borderStyle: 'dashed' }}>
          Add a new goal
        </Button>

        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, alignItems: 'stretch' }}>
          <Button
            variant="contained"
            fullWidth
            data-tour="new-month-start"
            disabled={picked.length === 0 || carryOver.isPending}
            onClick={start}
            startIcon={carryOver.isPending ? <CircularProgress size={16} color="inherit" /> : undefined}
            sx={{ height: 52, fontSize: 16 }}
          >
            Start {month} with {picked.length} {picked.length === 1 ? 'goal' : 'goals'}
          </Button>
          {theirs && (
            <Typography sx={{ fontSize: 12, color: COLORS.muted, textAlign: 'center' }}>{theirs}</Typography>
          )}
          <Button variant="text" onClick={onDismiss} sx={{ height: 40, color: COLORS.muted }}>
            Not now
          </Button>
        </Box>
      </Box>
    </Box>
  );
}
