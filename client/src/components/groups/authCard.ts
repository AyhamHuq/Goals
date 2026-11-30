import type { SxProps, Theme } from '@mui/material';

/** The form area of the sign-in and onboarding screens: fields stacked on the page ground. */
export const authCardSx: SxProps<Theme> = {
  width: '100%',
  display: 'grid',
  gap: 2,
  p: 0,
  bgcolor: 'transparent',
  boxShadow: 'none',
};

/** The main call to action across the sign-in flow (the theme's ink pill). */
export const primaryButtonSx: SxProps<Theme> = {
  minHeight: 52,
  fontSize: 16,
};
