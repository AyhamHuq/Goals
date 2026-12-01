import React from 'react';
import { Box, ButtonBase, SxProps, Theme } from '@mui/material';
import { COLORS, FONTS } from '../../theme/tokens';

// Plain form pieces in the redesign's look: 13px semibold labels over 14px-radius inputs.

export const LABEL_SX = {
  display: 'flex',
  flexDirection: 'column',
  gap: '6px',
  fontSize: 13,
  fontWeight: 600,
  color: COLORS.ink,
} as const;

type InputProps = React.InputHTMLAttributes<HTMLInputElement> & {
  /** Control height in px */
  height?: number;
  /** Space Grotesk figures, for amounts */
  figure?: boolean;
  /** A heavier border, to mark a changed value */
  emphasis?: boolean;
  sx?: SxProps<Theme>;
};

/** A single-line text input. Wrap it in <Field> (or aria-label it) to give it a name. */
export function TextInput({
  height = 48,
  figure = false,
  emphasis = false,
  sx,
  ...rest
}: InputProps) {
  return (
    <Box
      component="input"
      {...rest}
      sx={[
        {
          height,
          boxSizing: 'border-box',
          minWidth: 0,
          borderRadius: height <= 44 ? '12px' : '14px',
          border: emphasis ? `2px solid ${COLORS.ink}` : `1px solid ${COLORS.control}`,
          bgcolor: height <= 44 ? COLORS.inputBg : COLORS.surface,
          px: emphasis ? '13px' : '14px',
          fontFamily: figure ? FONTS.display : FONTS.body,
          fontSize: figure ? 24 : height <= 44 ? 15 : 16,
          fontWeight: figure ? 600 : 400,
          color: COLORS.ink,
          '&:focus': { outline: `2px solid ${COLORS.ink}`, outlineOffset: 1 },
          '&::placeholder': { color: COLORS.faint },
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    />
  );
}

/** A label wrapping its control, so the label text is the control's accessible name. */
export function Field({
  label,
  children,
  error,
  sx,
}: {
  label: React.ReactNode;
  children: React.ReactNode;
  /** Shown under the control, outside the label so it does not become part of the field's name */
  error?: string;
  sx?: SxProps<Theme>;
}) {
  return (
    <Box
      sx={[
        { display: 'flex', flexDirection: 'column', gap: '6px', minWidth: 0 },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    >
      <Box component="label" sx={LABEL_SX}>
        {label}
        {children}
      </Box>
      {error && <FieldError>{error}</FieldError>}
    </Box>
  );
}

/** A validation message under a field. */
export function FieldError({ children }: { children?: string }) {
  return children ? (
    <Box component="span" role="alert" sx={{ fontSize: 12, fontWeight: 600, color: COLORS.danger }}>
      {children}
    </Box>
  ) : null;
}

/** A pill the person can pick one of (a unit, a type) inside a radiogroup. */
export function ChoicePill({
  checked,
  onClick,
  children,
  dashedBorder = false,
}: {
  checked: boolean;
  onClick: () => void;
  children: React.ReactNode;
  dashedBorder?: boolean;
}) {
  return (
    <ButtonBase
      role="radio"
      aria-checked={checked}
      onClick={onClick}
      sx={{
        height: 40,
        px: 2,
        borderRadius: '20px',
        border: checked
          ? `1.5px ${dashedBorder ? 'dashed' : 'solid'} ${COLORS.ink}`
          : `1px solid ${COLORS.control}`,
        bgcolor: checked ? COLORS.ink : COLORS.surface,
        color: checked ? '#FFFFFF' : COLORS.ink,
        fontFamily: FONTS.body,
        fontSize: 14,
        fontWeight: 600,
        '&.Mui-focusVisible': { outline: `2px solid ${COLORS.ink}`, outlineOffset: 2 },
      }}
    >
      {children}
    </ButtonBase>
  );
}

/** The dashed "+ New unit" / "+ Add unit" button. */
export function DashedButton({
  children,
  onClick,
  disabled,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <ButtonBase
      type="button"
      onClick={onClick}
      disabled={disabled}
      sx={{
        alignSelf: 'flex-start',
        height: 40,
        px: 1.75,
        borderRadius: '20px',
        border: '1.5px dashed #CFCBC2',
        color: COLORS.ink,
        fontFamily: FONTS.body,
        fontSize: 14,
        fontWeight: 600,
        '&.Mui-focusVisible': { outline: `2px solid ${COLORS.ink}`, outlineOffset: 2 },
        '&.Mui-disabled': { color: COLORS.faint },
      }}
    >
      {children}
    </ButtonBase>
  );
}

/** Small grey explanatory text under a control. */
export function Hint({ children, id }: { children: React.ReactNode; id?: string }) {
  return (
    <Box
      component="span"
      id={id}
      sx={{ fontSize: 12, color: COLORS.muted, lineHeight: 1.45, fontWeight: 400 }}
    >
      {children}
    </Box>
  );
}
