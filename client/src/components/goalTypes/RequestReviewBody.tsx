import React from 'react';
import { Box, Typography } from '@mui/material';
import { COLORS } from '../../theme/tokens';
import { parsePositive, fmtRate } from '../../utils/unitRates';
import { InitialAvatar } from '../shared/ui';
import { InfoIcon } from '../shell/icons';
import { Field } from '../goals/fields';
import GoalTypeEditor, { KIND_LABELS } from '../goals/GoalTypeEditor';
import UnitRateRow from '../goals/UnitRateRow';
import { mainUnit, rateChanged, wasLabel } from '../goals/typeDraft';
import { RequestItem, ago, forGoals } from './requests';
import type { RequestReview } from './useRequestReview';

/** "Sara proposed this for “Swim 40 laps” · 2h ago", with her initial. */
export function ProposerLine({ item }: { item: RequestItem }) {
  const who = item.req.proposed_by?.display_name ?? 'Someone';
  const goals = forGoals(item);
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, fontSize: 14 }}>
      <InitialAvatar name={who} color={COLORS.faint} size={32} />
      <Box component="span" sx={{ lineHeight: 1.4 }}>
        <Box component="span" sx={{ fontWeight: 600 }}>
          {who}
        </Box>{' '}
        proposed this{goals ? ` ${goals}` : ''} · {ago(item.req.created_at)}
      </Box>
    </Box>
  );
}

/** Editing a proposed unit: just its rate against the type's main unit. */
function UnitRequestEditor({
  item,
  review,
}: {
  item: Extract<RequestItem, { kind: 'unit' }>;
  review: RequestReview;
}) {
  const { draft, setDraft, proposedUnit } = review;
  const main = mainUnit(draft);
  if (!proposedUnit) return null;
  const setUnit = (patch: Partial<typeof proposedUnit>) =>
    setDraft({
      ...draft,
      units: draft.units.map((u) => (u.key === proposedUnit.key ? { ...u, ...patch } : u)),
    });
  const swap = () => {
    const n = parsePositive(proposedUnit.rate);
    setUnit({
      flipped: !proposedUnit.flipped,
      rate: n === null ? proposedUnit.rate : fmtRate(1 / n),
    });
  };
  const approvedUnits = draft.units.filter((u) => u.key !== proposedUnit.key);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
        <Box component="span" sx={{ fontSize: 13, fontWeight: 600 }}>
          {item.req.category.name} units
        </Box>
        <Box component="span" sx={{ fontSize: 15 }}>
          {approvedUnits.map((u) => u.name).join(', ')}{' '}
          <Box component="span" sx={{ color: COLORS.muted }}>
            · main: {main.name}
          </Box>
        </Box>
      </Box>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
        <Box component="span" sx={{ fontSize: 13, fontWeight: 600 }}>
          New unit: {item.req.name}
        </Box>
        <UnitRateRow
          left={proposedUnit.flipped ? proposedUnit.name : main.name}
          right={proposedUnit.flipped ? main.name : proposedUnit.name}
          value={proposedUnit.rate}
          onChange={(rate) => setUnit({ rate })}
          was={rateChanged(proposedUnit) ? wasLabel(proposedUnit) : null}
          changed={rateChanged(proposedUnit)}
          onSwap={swap}
        />
      </Box>
    </Box>
  );
}

/**
 * What an admin reviews for one request: the editable type (or unit rate), the "similar type" box,
 * and the note shown if it is not approved. Shared by the desktop panel and the phone page.
 */
export default function RequestReviewBody({
  item,
  review,
  desktop,
}: {
  item: RequestItem;
  review: RequestReview;
  desktop: boolean;
}) {
  const { draft, setDraft, note, setNote, error } = review;
  const proposer = item.req.proposed_by?.display_name ?? 'them';
  const similar = item.kind === 'type' ? item.req.similar : [];
  const kindHint =
    item.kind === 'type' && !desktop
      ? draft.goal_type === 'accumulation'
        ? `${KIND_LABELS.accumulation} adds up logs toward a target. Weight-style types use Latest reading, with a start value and target.`
        : `${KIND_LABELS.measurement} replaces the last log, with a start value and a target.`
      : undefined;

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <Box
        component="section"
        aria-label="Edit before approving"
        sx={{
          display: 'flex',
          flexDirection: 'column',
          gap: 2,
          ...(desktop
            ? {}
            : {
                bgcolor: COLORS.surface,
                border: `1px solid ${COLORS.border}`,
                borderRadius: '20px',
                p: 2,
              }),
        }}
      >
        <Typography sx={{ fontSize: 13, color: COLORS.muted }}>
          {desktop
            ? `Fix anything before approving. ${proposer}'s goal stays waiting until you decide.`
            : 'You can fix anything before approving.'}
        </Typography>
        {item.kind === 'type' ? (
          <GoalTypeEditor draft={draft} onChange={setDraft} kindEditable kindHint={kindHint} />
        ) : (
          <UnitRequestEditor item={item} review={review} />
        )}
      </Box>

      {similar.length > 0 && (
        <Box
          role="note"
          sx={{
            display: 'flex',
            gap: 1.25,
            p: '12px 14px',
            borderRadius: '14px',
            bgcolor: '#F0EEE8',
            fontSize: 13,
            lineHeight: 1.45,
          }}
        >
          <Box sx={{ flexShrink: 0, mt: '1px', display: 'flex' }}>
            <InfoIcon size={18} />
          </Box>
          <span>
            Similar type:{' '}
            {similar.map((s, i) => (
              <React.Fragment key={s.id}>
                {i > 0 && ', '}
                <Box component="span" sx={{ fontWeight: 600 }}>
                  {s.name}
                </Box>{' '}
                ({s.units.join(', ')})
              </React.Fragment>
            ))}
            .
          </span>
        </Box>
      )}

      <Field label={`Note to ${proposer} (optional)`}>
        <Box
          component="textarea"
          rows={2}
          value={note}
          onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setNote(e.target.value)}
          maxLength={300}
          placeholder="Shown if you don't approve, e.g. why, or what to use instead"
          sx={{
            borderRadius: '14px',
            border: `1px solid ${COLORS.control}`,
            bgcolor: COLORS.surface,
            p: '12px 14px',
            fontSize: 15,
            fontFamily: 'inherit',
            color: COLORS.ink,
            resize: 'none',
            fontWeight: 400,
          }}
        />
      </Field>

      {error && (
        <Typography role="alert" sx={{ fontSize: 13, fontWeight: 600, color: COLORS.danger }}>
          {error}
        </Typography>
      )}
    </Box>
  );
}
