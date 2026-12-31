import React, { useId } from 'react';
import { Box, ButtonBase, Typography } from '@mui/material';
import type { FrequencyType } from '../../types';
import { COLORS, FONTS, WAITING } from '../../theme/tokens';
import { rateLabel } from '../../constants/unitConversions';
import { newUnitHint, parsePositive, toBaseFromReference } from '../../utils/unitRates';
import { SegmentedControl } from '../shared/ui';
import { ClockIcon, TypeBadge } from '../shell/icons';
import { ChoicePill, DashedButton, Field, FieldError, Hint, TextInput } from './fields';
import {
  DetailsErrors,
  DetailsState,
  SelectedType,
  mainUnitOf,
  referenceUnit,
} from './goalFormState';
import UnitRateRow from './UnitRateRow';

const capitalise = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** The line under the chosen type: "1 juz = 20 pages", "Pages only", or its units. */
function typeSubtitle(type: SelectedType): string {
  const prefix = type.goal_type === 'measurement' ? 'Latest reading · ' : '';
  const main = mainUnitOf(type.units);
  if (type.units.length === 1 && main) return `${prefix}${capitalise(main.name)} only`;
  const other = type.units.find((u) => u !== main && u.to_base !== null);
  const label = main && other ? rateLabel(main, other) : null;
  return prefix + (label ?? type.units.map((u) => u.name).join(' · '));
}

function directionHint(start: string, target: string): string {
  const s = parsePositive(start);
  const t = parsePositive(target);
  if (s === null || t === null || s === t) return '';
  return t < s
    ? ' Going down counts as progress, because your target is below your start.'
    : ' Going up counts as progress, because your target is above your start.';
}

const FREQUENCY_OPTIONS: { value: FrequencyType; label: string }[] = [
  { value: 'total', label: 'Total' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
];

/** The amber "an admin needs to approve this" notice. */
export function ApprovalNotice({ children }: { children: React.ReactNode }) {
  return (
    <Box
      role="note"
      sx={{
        display: 'flex',
        gap: 1.25,
        p: '12px 14px',
        borderRadius: '14px',
        bgcolor: WAITING.bg,
        border: `1px solid ${WAITING.noticeBorder}`,
        color: WAITING.noticeFg,
        fontSize: 13,
        lineHeight: 1.45,
      }}
    >
      <Box sx={{ flexShrink: 0, mt: '1px', display: 'flex' }}>
        <ClockIcon size={18} />
      </Box>
      <span>{children}</span>
    </Box>
  );
}

interface GoalDetailsFieldsProps {
  desktop: boolean;
  type: SelectedType;
  form: DetailsState;
  onChange: (patch: Partial<DetailsState>) => void;
  onChangeType: () => void;
  /** The "When" choices */
  when: React.ReactNode;
  /** The label of a total target: "Target for November", "Target by Mar 31" */
  totalLabel: string;
  /** "Nov 30": the goal's last day */
  endLabel: string;
  /** What to know about this target: pace, another goal of the type, entries left outside */
  notes: React.ReactNode;
  /** The name is asked here for a plain month goal, and on the review step otherwise */
  showName: boolean;
  /** Whether "+ New unit" is offered (not for proposed types, nor when editing) */
  canAddUnit: boolean;
  errors: DetailsErrors;
  /** The approval notice's first sentence; null when nothing needs approval */
  approvalText: string | null;
}

/** "How much, and by when": the type, when, how often, target, unit (or a new unit) and name. */
export default function GoalDetailsFields({
  desktop,
  type,
  form,
  onChange,
  onChangeType,
  when,
  totalLabel,
  endLabel,
  notes,
  showName,
  canAddUnit,
  errors,
  approvalText,
}: GoalDetailsFieldsProps) {
  const targetId = useId();
  const isMeasurement = type.goal_type === 'measurement';
  const chosen = form.unit || mainUnitOf(type.units)?.name || '';
  const reference = referenceUnit(type, form);
  const referenceOptions = type.units.filter((u) => u.to_base !== null).map((u) => u.name);
  const newRate = parsePositive(form.newUnitRate);
  const newName = form.newUnitName.trim();

  const targetLabel =
    form.frequency === 'daily'
      ? 'Target per day'
      : form.frequency === 'weekly'
        ? 'Target per week'
        : totalLabel;
  const figureHeight = desktop ? 46 : 56;
  const figureSx = desktop ? { fontSize: 20 } : undefined;

  const typeRow = (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1.5,
        bgcolor: COLORS.surface,
        border: `1px solid ${COLORS.border}`,
        borderRadius: '16px',
        p: '12px 8px 12px 12px',
      }}
    >
      <TypeBadge icon={type.icon} size={40} />
      <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }}>
        <Typography component="span" sx={{ fontSize: 16, fontWeight: 600 }}>
          {type.name}
        </Typography>
        {type.isNew ? (
          <Typography component="span" sx={{ fontSize: 12, fontWeight: 600, color: WAITING.fg }}>
            New type · needs approval
          </Typography>
        ) : (
          <Typography component="span" sx={{ fontSize: 12, color: COLORS.muted }}>
            {typeSubtitle(type)}
          </Typography>
        )}
      </Box>
      <ButtonBase
        onClick={onChangeType}
        sx={{
          height: 44,
          px: 1.5,
          borderRadius: '22px',
          fontSize: 14,
          fontWeight: 600,
          fontFamily: FONTS.body,
          '&.Mui-focusVisible': { outline: `2px solid ${COLORS.ink}` },
        }}
      >
        Change
      </ButtonBase>
    </Box>
  );

  const unitChips = (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
      {desktop && (
        <Box component="span" sx={{ fontSize: 13, fontWeight: 600 }}>
          Unit
        </Box>
      )}
      <Box role="radiogroup" aria-label="Unit" sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
        {type.units.map((u) => (
          <ChoicePill
            key={u.name}
            checked={!form.addingUnit && chosen.toLowerCase() === u.name.toLowerCase()}
            onClick={() => onChange({ unit: u.name, addingUnit: false })}
          >
            {u.name}
          </ChoicePill>
        ))}
        {form.addingUnit && (
          <ChoicePill checked dashedBorder onClick={() => undefined}>
            {newName ? `${newName} · new` : 'New unit'}
          </ChoicePill>
        )}
        {canAddUnit && !form.addingUnit && (
          <DashedButton onClick={() => onChange({ addingUnit: true })}>+ New unit</DashedButton>
        )}
      </Box>
      <FieldError>{errors.unit}</FieldError>
    </Box>
  );

  const newUnit = form.addingUnit && reference && (
    <Box
      component="section"
      aria-label="New unit"
      sx={{
        bgcolor: COLORS.surface,
        border: `1px solid ${COLORS.border}`,
        borderRadius: '18px',
        p: 2,
        display: 'flex',
        flexDirection: 'column',
        gap: 1.5,
      }}
    >
      {!desktop && (
        <Typography component="span" sx={{ fontSize: 14, fontWeight: 600 }}>
          New unit for {type.name}
        </Typography>
      )}
      <Field label={desktop ? 'New unit name' : 'Unit name'}>
        <TextInput
          height={44}
          value={form.newUnitName}
          onChange={(e) => onChange({ newUnitName: e.target.value })}
          placeholder="e.g. hizb"
        />
      </Field>
      <UnitRateRow
        left={newName}
        right={{
          options: referenceOptions,
          value: reference.name,
          onChange: (name) => onChange({ newUnitRef: name }),
        }}
        value={form.newUnitRate}
        onChange={(newUnitRate) => onChange({ newUnitRate })}
      />
      <Hint>
        {newName && newRate !== null && reference.to_base !== null
          ? newUnitHint(
              newName,
              toBaseFromReference(newRate, reference.to_base),
              type.units,
              reference.name,
            )
          : 'Rates can be approximate. Logs in any of these units convert automatically.'}
      </Hint>
    </Box>
  );

  const targetField = (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: '6px', minWidth: 0 }}>
      <Box component="label" htmlFor={targetId} sx={{ fontSize: 13, fontWeight: 600 }}>
        {targetLabel}
      </Box>
      <Box sx={{ position: 'relative', display: 'flex' }}>
        <TextInput
          id={targetId}
          data-tour="goal-target"
          figure
          height={figureHeight}
          inputMode="decimal"
          value={form.target}
          onChange={(e) => onChange({ target: e.target.value })}
          sx={[{ flex: 1, pr: '96px' }, ...(figureSx ? [figureSx] : [])]}
        />
        <Box
          component="span"
          aria-hidden="true"
          sx={{
            position: 'absolute',
            right: 16,
            top: 0,
            bottom: 0,
            display: 'flex',
            alignItems: 'center',
            fontSize: 15,
            fontWeight: 500,
            color: COLORS.muted,
            pointerEvents: 'none',
          }}
        >
          {form.addingUnit ? newName : chosen}
        </Box>
      </Box>
      <FieldError>{errors.target}</FieldError>
    </Box>
  );

  return (
    <Box
      component="form"
      noValidate
      onSubmit={(e: React.FormEvent) => e.preventDefault()}
      sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}
    >
      {typeRow}
      {when}

      {isMeasurement ? (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
          <Box
            sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 1.25 }}
          >
            <Field label="Starting at" error={errors.start}>
              <TextInput
                figure
                height={figureHeight}
                inputMode="decimal"
                value={form.start}
                onChange={(e) => onChange({ start: e.target.value })}
                sx={figureSx}
              />
            </Field>
            <Field label={`Target by ${endLabel}`} error={errors.target}>
              <TextInput
                figure
                height={figureHeight}
                inputMode="decimal"
                value={form.target}
                onChange={(e) => onChange({ target: e.target.value })}
                sx={figureSx}
              />
            </Field>
          </Box>
          <Hint>
            You&apos;ll log your latest reading. Progress is how far you&apos;ve moved from your
            start toward the target.
            {directionHint(form.start, form.target)}
          </Hint>
          {notes}
          {unitChips}
        </Box>
      ) : (
        <Box data-tour="goal-how-much" sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
          <Box component="fieldset" sx={{ border: 'none', m: 0, p: 0, minWidth: 0 }}>
            <Box component="legend" sx={{ fontSize: 13, fontWeight: 600, p: 0, mb: 1 }}>
              How often
            </Box>
            <SegmentedControl
              ariaLabel="How often"
              fullWidth
              value={form.frequency}
              onChange={(frequency) => onChange({ frequency })}
              options={FREQUENCY_OPTIONS}
            />
          </Box>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
            {targetField}
            {notes}
            {unitChips}
          </Box>
        </Box>
      )}

      {newUnit}

      {showName && (
        <Field label="Name your goal (optional)">
          <TextInput
            value={form.title}
            onChange={(e) => onChange({ title: e.target.value })}
            placeholder="e.g. Finish the book by month end"
          />
        </Field>
      )}

      {approvalText && (
        <ApprovalNotice>
          {approvalText} Your goal shows on Today right away, and you can start logging once
          it&apos;s approved.
        </ApprovalNotice>
      )}
    </Box>
  );
}
