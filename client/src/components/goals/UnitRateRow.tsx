import React from 'react';
import { Box, ButtonBase } from '@mui/material';
import { COLORS, FONTS } from '../../theme/tokens';
import { CloseIcon } from '../shell/icons';
import { TextInput } from './fields';

interface UnitRateRowProps {
  /** The unit the rate is for: "1 {left} =" */
  left: string;
  /** What it equals: a fixed unit name, or a choice of existing units */
  right: string | { options: string[]; value: string; onChange: (name: string) => void };
  /** The typed n in "1 {left} = n {right}" */
  value: string;
  onChange: (value: string) => void;
  /** The saved rate in this row's direction ("was 25"), shown beside an edited one */
  was?: string | null;
  /** Mark the rate as changed from `was` */
  changed?: boolean;
  /** Read the row the other way round ("1 lap = 25 meters" <-> "1 meter = 0.04 laps") */
  onSwap?: () => void;
  onRemove?: () => void;
  removeLabel?: string;
}

/** "1 hizb = [10] pages": a rate against another unit, typed as a plain number. */
export default function UnitRateRow({
  left,
  right,
  value,
  onChange,
  was,
  changed = false,
  onSwap,
  onRemove,
  removeLabel,
}: UnitRateRowProps) {
  const rightName = typeof right === 'string' ? right : right.value;
  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 1,
        fontSize: 15,
        fontWeight: 600,
        color: COLORS.ink,
      }}
    >
      <span>1 {left || '…'} =</span>
      <TextInput
        height={44}
        inputMode="decimal"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={`How many ${rightName} in 1 ${left}`}
        emphasis={changed}
        sx={{ width: 72 }}
      />
      {typeof right === 'string' ? (
        <span>{right || '…'}</span>
      ) : (
        <Box
          component="select"
          aria-label="Existing unit"
          value={right.value}
          onChange={(e: React.ChangeEvent<HTMLSelectElement>) => right.onChange(e.target.value)}
          sx={{
            height: 44,
            borderRadius: '12px',
            border: `1px solid ${COLORS.control}`,
            bgcolor: COLORS.inputBg,
            px: 1.25,
            fontFamily: FONTS.body,
            fontSize: 15,
            color: COLORS.ink,
            '&:focus': { outline: `2px solid ${COLORS.ink}`, outlineOffset: 1 },
          }}
        >
          {right.options.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </Box>
      )}
      {was && (
        <Box component="span" sx={{ fontSize: 12, fontWeight: 500, color: COLORS.muted }}>
          was {was}
        </Box>
      )}
      {onSwap && (
        <ButtonBase
          type="button"
          aria-label={`Read this the other way round`}
          onClick={onSwap}
          sx={{
            height: 36,
            px: 1.25,
            borderRadius: '18px',
            color: COLORS.muted,
            fontSize: 13,
            fontWeight: 600,
            '&:hover': { color: COLORS.ink },
          }}
        >
          Swap
        </ButtonBase>
      )}
      {onRemove && (
        <ButtonBase
          type="button"
          aria-label={removeLabel ?? `Remove ${left}`}
          onClick={onRemove}
          sx={{
            width: 40,
            height: 40,
            borderRadius: '20px',
            color: COLORS.muted,
            ml: 'auto',
            '&:hover': { color: COLORS.ink },
          }}
        >
          <CloseIcon size={18} />
        </ButtonBase>
      )}
    </Box>
  );
}
