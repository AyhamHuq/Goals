import type { SxProps, Theme } from '@mui/material';

/** The white card the onboarding screens sit in on top of AuthShell's gradient. */
export const authCardSx: SxProps<Theme> = {
  width: '100%',
  borderRadius: 4,
  p: 3,
  display: 'grid',
  gap: 2,
  boxShadow: '0 12px 40px rgba(0,0,0,0.25)',
};

/** The purple call-to-action button used across the sign-in flow. */
export const primaryButtonSx: SxProps<Theme> = {
  py: 1.5,
  fontWeight: 800,
  borderRadius: 3,
  bgcolor: '#6C5CE7',
  '&:hover': { bgcolor: '#5A4BD1' },
};
