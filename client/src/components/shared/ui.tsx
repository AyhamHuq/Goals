import React from 'react';
import { Box, ButtonBase, SxProps, Theme } from '@mui/material';
import { COLORS, FONTS, RADII } from '../../theme/tokens';

// Small building blocks shared by the redesigned screens.

/** A coloured circle with someone's initial. Decorative: the name is always written next to it. */
export function InitialAvatar({
  name,
  color,
  size = 40,
  ring = false,
}: {
  name: string;
  color: string;
  size?: number;
  /** White outline, for overlapping stacks */
  ring?: boolean;
}) {
  return (
    <Box
      component="span"
      aria-hidden="true"
      sx={{
        width: size,
        height: size,
        flexShrink: 0,
        borderRadius: '50%',
        bgcolor: color,
        color: '#FFFFFF',
        fontWeight: 700,
        fontSize: Math.round(size * 0.4),
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        border: ring ? '2px solid #FFFFFF' : 'none',
        boxSizing: 'border-box',
      }}
    >
      {(name.trim()[0] ?? '?').toUpperCase()}
    </Box>
  );
}

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  /** The name the tour points at it by (data-tour) */
  tour?: string;
}

/** Pill-shaped segmented control (a tablist), e.g. People / By goal type. */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  size = 'medium',
  fullWidth = false,
  sx,
}: {
  options: SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  size?: 'small' | 'medium';
  fullWidth?: boolean;
  sx?: SxProps<Theme>;
}) {
  const height = size === 'small' ? 32 : 38;
  return (
    <Box
      role="tablist"
      aria-label={ariaLabel}
      sx={[
        {
          display: fullWidth ? 'grid' : 'inline-flex',
          gridTemplateColumns: fullWidth ? `repeat(${options.length}, minmax(0, 1fr))` : undefined,
          gap: '4px',
          bgcolor: COLORS.segBg,
          p: '3px',
          borderRadius: RADII.pill,
          alignSelf: 'flex-start',
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    >
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <ButtonBase
            key={o.value}
            role="tab"
            aria-selected={selected}
            data-tour={o.tour}
            onClick={() => onChange(o.value)}
            sx={{
              height,
              px: size === 'small' ? 1.75 : 2.25,
              borderRadius: RADII.pill,
              fontSize: size === 'small' ? 13 : 14,
              fontWeight: 600,
              fontFamily: FONTS.body,
              color: selected ? COLORS.ink : COLORS.muted,
              bgcolor: selected ? COLORS.surface : 'transparent',
              boxShadow: selected ? '0 1px 2px rgba(59,56,51,0.12)' : 'none',
              '&.Mui-focusVisible': { outline: `2px solid ${COLORS.ink}`, outlineOffset: 1 },
            }}
          >
            {o.label}
          </ButtonBase>
        );
      })}
    </Box>
  );
}

/**
 * Progress bar with an optional pace tick: the fill shows progress, the dark tick shows where
 * the goal should be by the selected day.
 */
export function PaceBar({
  pct,
  color,
  tickPct = null,
  height = 8,
}: {
  pct: number;
  color: string;
  tickPct?: number | null;
  height?: number;
}) {
  const fill = pct <= 0 ? 0 : Math.max(2, Math.min(100, pct));
  return (
    <Box sx={{ position: 'relative', height, borderRadius: height / 2, bgcolor: COLORS.track }}>
      <Box
        sx={{
          position: 'absolute',
          left: 0,
          top: 0,
          bottom: 0,
          width: `${fill}%`,
          bgcolor: color,
          borderRadius: height / 2,
          transition: 'width 300ms ease',
        }}
      />
      {tickPct !== null && (
        <Box
          title="Where you should be today"
          sx={{
            position: 'absolute',
            left: `calc(${tickPct}% - 1px)`,
            top: -4,
            bottom: -4,
            width: 2,
            borderRadius: 1,
            bgcolor: COLORS.ink,
          }}
        />
      )}
    </Box>
  );
}

/** Rounded status chip (streak, challenge, "12 ahead"). */
export function Pill({
  children,
  bg,
  fg,
  icon,
  tour,
  sx,
}: {
  children: React.ReactNode;
  bg: string;
  fg: string;
  icon?: React.ReactNode;
  /** The name the tour points at it by (data-tour) */
  tour?: string;
  sx?: SxProps<Theme>;
}) {
  return (
    <Box
      component="span"
      data-tour={tour}
      sx={[
        {
          display: 'inline-flex',
          alignItems: 'center',
          gap: '6px',
          height: 30,
          px: 1.5,
          borderRadius: RADII.pill,
          bgcolor: bg,
          color: fg,
          fontSize: 13,
          fontWeight: 600,
          whiteSpace: 'nowrap',
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    >
      {icon}
      {children}
    </Box>
  );
}

/** Big Space Grotesk number, used for values and percentages. */
export function Figure({
  children,
  size = 22,
  color,
  sx,
}: {
  children: React.ReactNode;
  size?: number;
  color?: string;
  sx?: SxProps<Theme>;
}) {
  return (
    <Box
      component="span"
      sx={[
        {
          fontFamily: FONTS.display,
          fontSize: size,
          fontWeight: 600,
          letterSpacing: size >= 40 ? '-0.03em' : '-0.02em',
          lineHeight: 1.1,
          color,
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    >
      {children}
    </Box>
  );
}
