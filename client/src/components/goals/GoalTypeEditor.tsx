import React, { useState } from 'react';
import { Box, ButtonBase } from '@mui/material';
import type { GoalType } from '../../types';
import { COLORS, TYPE_TINTS } from '../../theme/tokens';
import { fmtRate, parsePositive } from '../../utils/unitRates';
import { SegmentedControl } from '../shared/ui';
import { TYPE_ICONS, TYPE_ICON_KEYS, TypeIcon } from '../shell/icons';
import { DashedButton, Field, Hint, TextInput } from './fields';
import UnitRateRow from './UnitRateRow';
import {
  MAX_UNITS,
  TypeDraft,
  UnitDraft,
  mainUnit,
  newUnitDraft,
  rateChanged,
  wasLabel,
} from './typeDraft';

export const KIND_LABELS: Record<GoalType, string> = {
  accumulation: 'Running total',
  measurement: 'Latest reading',
};

/** Radio grid of the curated type icons. */
export function IconPicker({
  value,
  onChange,
  columns = 6,
}: {
  value: string;
  onChange: (icon: string) => void;
  columns?: number;
}) {
  return (
    <Box
      role="radiogroup"
      aria-label="Icon"
      sx={{ display: 'grid', gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gap: 1 }}
    >
      {TYPE_ICON_KEYS.map((key) => {
        const checked = key === value;
        return (
          <ButtonBase
            key={key}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={TYPE_ICONS[key].label}
            onClick={() => onChange(key)}
            sx={{
              height: 48,
              borderRadius: '14px',
              border: checked ? `2px solid ${COLORS.ink}` : `1px solid ${COLORS.control}`,
              bgcolor: checked ? TYPE_TINTS[key].tint : COLORS.surface,
              color: checked ? TYPE_TINTS[key].ink : COLORS.ink,
              '&.Mui-focusVisible': { outline: `2px solid ${COLORS.ink}`, outlineOffset: 2 },
            }}
          >
            <TypeIcon icon={key} size={22} />
          </ButtonBase>
        );
      })}
    </Box>
  );
}

/** Main unit plus the other units with their rates, "+ Add unit" and removable new units. */
export function UnitsEditor({
  draft,
  onChange,
  addLabel = '+ Add unit',
}: {
  draft: TypeDraft;
  onChange: (draft: TypeDraft) => void;
  addLabel?: string;
}) {
  const main = mainUnit(draft);
  const mainName = main.name.trim();

  const setUnit = (key: string, patch: Partial<UnitDraft>) =>
    onChange({ ...draft, units: draft.units.map((u) => (u.key === key ? { ...u, ...patch } : u)) });
  const swap = (u: UnitDraft) => {
    const n = parsePositive(u.rate);
    setUnit(u.key, { flipped: !u.flipped, rate: n === null ? u.rate : fmtRate(1 / n) });
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
      <Box component="span" sx={{ fontSize: 13, fontWeight: 600 }}>
        Units
      </Box>

      {main.id === undefined ? (
        <Field label="Main unit">
          <TextInput
            data-tour="type-unit"
            height={44}
            value={main.name}
            placeholder="e.g. laps"
            onChange={(e) => setUnit(main.key, { name: e.target.value })}
          />
        </Field>
      ) : (
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 1,
            height: 44,
            px: 1.5,
            borderRadius: '12px',
            bgcolor: '#F7F5F0',
            fontSize: 15,
          }}
        >
          <Box component="span" sx={{ flex: 1, fontWeight: 600 }}>
            {main.name}
          </Box>
          <Box component="span" sx={{ fontSize: 12, fontWeight: 600, color: COLORS.muted }}>
            Main unit
          </Box>
        </Box>
      )}

      {draft.units
        .filter((u) => !u.isMain)
        .map((u) => {
          const isNew = u.id === undefined;
          const unitName = u.name.trim();
          return (
            <Box key={u.key} sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
              {isNew ? (
                <TextInput
                  height={44}
                  aria-label="Unit name"
                  placeholder="Unit name, e.g. meters"
                  value={u.name}
                  onChange={(e) => setUnit(u.key, { name: e.target.value })}
                />
              ) : (
                <Box component="span" sx={{ fontSize: 15, fontWeight: 600 }}>
                  {u.name}
                </Box>
              )}
              <UnitRateRow
                left={u.flipped ? unitName : mainName}
                right={u.flipped ? mainName : unitName}
                value={u.rate}
                onChange={(rate) => setUnit(u.key, { rate })}
                was={rateChanged(u) ? wasLabel(u) : null}
                changed={rateChanged(u)}
                onSwap={() => swap(u)}
                onRemove={
                  isNew
                    ? () =>
                        onChange({ ...draft, units: draft.units.filter((x) => x.key !== u.key) })
                    : undefined
                }
                removeLabel={`Remove ${unitName || 'unit'}`}
              />
            </Box>
          );
        })}

      <DashedButton
        onClick={() => onChange({ ...draft, units: [...draft.units, newUnitDraft()] })}
        disabled={draft.units.length >= MAX_UNITS}
      >
        {addLabel}
      </DashedButton>
    </Box>
  );
}

interface GoalTypeEditorProps {
  draft: TypeDraft;
  onChange: (draft: TypeDraft) => void;
  /** Whether the tracking kind can still be changed (a proposal under review; not an approved type) */
  kindEditable?: boolean;
  /** Text under "How it's tracked" */
  kindHint?: string;
}

/**
 * Name, icon, tracking kind and units with rates of a goal type. Used by an admin reviewing a
 * proposal and by Edit on an approved type. Existing units keep their names; their rates can change.
 */
export default function GoalTypeEditor({
  draft,
  onChange,
  kindEditable = false,
  kindHint,
}: GoalTypeEditorProps) {
  const [iconsOpen, setIconsOpen] = useState(false);
  const tint = TYPE_TINTS[draft.icon] ?? TYPE_TINTS.star;

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <Box sx={{ display: 'flex', gap: 1.25, alignItems: 'flex-end' }}>
        <ButtonBase
          type="button"
          aria-label="Change icon"
          aria-expanded={iconsOpen}
          onClick={() => setIconsOpen((o) => !o)}
          sx={{
            width: 48,
            height: 48,
            flexShrink: 0,
            borderRadius: '14px',
            border: `1px solid ${COLORS.control}`,
            bgcolor: tint.tint,
            color: tint.ink,
            '&.Mui-focusVisible': { outline: `2px solid ${COLORS.ink}`, outlineOffset: 2 },
          }}
        >
          <TypeIcon icon={draft.icon} size={22} />
        </ButtonBase>
        <Field label="Name" sx={{ flex: 1 }}>
          <TextInput
            value={draft.name}
            onChange={(e) => onChange({ ...draft, name: e.target.value })}
          />
        </Field>
      </Box>
      {iconsOpen && (
        <IconPicker value={draft.icon} onChange={(icon) => onChange({ ...draft, icon })} />
      )}

      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
        <Box component="span" sx={{ fontSize: 13, fontWeight: 600 }}>
          How it&apos;s tracked
        </Box>
        {kindEditable ? (
          <SegmentedControl
            ariaLabel="How it's tracked"
            fullWidth
            value={draft.goal_type}
            onChange={(goal_type) => onChange({ ...draft, goal_type })}
            options={[
              { value: 'accumulation', label: KIND_LABELS.accumulation },
              { value: 'measurement', label: KIND_LABELS.measurement },
            ]}
          />
        ) : (
          <Box component="span" sx={{ fontSize: 15 }}>
            {KIND_LABELS[draft.goal_type]}
          </Box>
        )}
        {kindHint && <Hint>{kindHint}</Hint>}
      </Box>

      <UnitsEditor draft={draft} onChange={onChange} />
    </Box>
  );
}
