import React from 'react';
import { Box, ButtonBase } from '@mui/material';
import type { Category } from '../../../types';
import { COLORS, FONTS, SECTION_LABEL_SX, WAITING } from '../../../theme/tokens';
import { PlusIcon, TypeBadge } from '../../shell/icons';
import { SelectedType, unitList } from '../goalFormState';

const CARD = {
  minHeight: 104,
  textAlign: 'left',
  borderRadius: '18px',
  p: 1.75,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  justifyContent: 'space-between',
  gap: 1.25,
  color: COLORS.ink,
  fontFamily: FONTS.body,
  '&.Mui-focusVisible': { outline: `2px solid ${COLORS.ink}`, outlineOffset: 2 },
} as const;

function TypeCard({
  id,
  icon,
  name,
  detail,
  detailColor = COLORS.muted,
  selected,
  onClick,
}: {
  id?: string;
  icon: string | null;
  name: string;
  detail: string;
  detailColor?: string;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <ButtonBase
      data-tour="goal-type"
      data-tour-id={id}
      onClick={onClick}
      aria-current={selected ? 'true' : undefined}
      sx={{
        ...CARD,
        bgcolor: COLORS.surface,
        border: selected ? `2px solid ${COLORS.ink}` : `1px solid ${COLORS.border}`,
        ...(selected && { p: '13px' }),
      }}
    >
      <TypeBadge icon={icon} size={36} />
      <Box component="span" sx={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
        <Box component="span" sx={{ fontSize: 15, fontWeight: 600 }}>
          {name}
        </Box>
        <Box component="span" sx={{ fontSize: 12, color: detailColor }}>
          {detail}
        </Box>
      </Box>
    </ButtonBase>
  );
}

/** The group's goal types, the one being proposed, and a dashed "Propose a type" card. */
export default function TypeGrid({
  types,
  selectedId,
  proposed,
  proposedSelected,
  onPick,
  onPickProposed,
  onPropose,
  desktop,
}: {
  types: Category[];
  selectedId: string | undefined;
  proposed: SelectedType | null;
  proposedSelected: boolean;
  onPick: (id: string) => void;
  onPickProposed: () => void;
  onPropose?: () => void;
  desktop: boolean;
}) {
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
      <Box component="h3" sx={SECTION_LABEL_SX}>
        Your group&apos;s types
      </Box>
      <Box
        data-tour="goal-types"
        sx={{
          display: 'grid',
          gridTemplateColumns: `repeat(${desktop ? 3 : 2}, minmax(0, 1fr))`,
          gap: 1.25,
        }}
      >
        {types.map((t) => (
          <TypeCard
            key={t.id}
            id={t.id}
            icon={t.icon}
            name={t.name}
            detail={unitList(t)}
            selected={selectedId === t.id}
            onClick={() => onPick(t.id)}
          />
        ))}
        {proposed && (
          <TypeCard
            icon={proposed.icon}
            name={proposed.name}
            detail="New type · needs approval"
            detailColor={WAITING.fg}
            selected={proposedSelected}
            onClick={onPickProposed}
          />
        )}
        {onPropose && (
          <ButtonBase data-tour="propose-type" onClick={onPropose} sx={{ ...CARD, border: '1.5px dashed #CFCBC2' }}>
            <Box
              component="span"
              aria-hidden="true"
              sx={{
                width: 36,
                height: 36,
                borderRadius: '12px',
                bgcolor: COLORS.segBg,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <PlusIcon size={20} />
            </Box>
            <Box component="span" sx={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
              <Box component="span" sx={{ fontSize: 15, fontWeight: 600 }}>
                Propose a type
              </Box>
              <Box component="span" sx={{ fontSize: 12, color: COLORS.muted }}>
                An admin approves it
              </Box>
            </Box>
          </ButtonBase>
        )}
      </Box>
    </Box>
  );
}
