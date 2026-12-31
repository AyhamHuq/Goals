import React from 'react';
import { Box, Button, Typography } from '@mui/material';
import { COLORS, RADII } from '../../theme/tokens';
import { useOpenTour } from './useOpenTour';

/** Under the empty Today of someone who has never logged: a way into the tour. */
export default function NewHere() {
  const openTour = useOpenTour();
  return (
    <Box
      component="section"
      aria-label="New here?"
      sx={{ bgcolor: COLORS.heroBg, borderRadius: RADII.card, p: '18px 20px 20px', display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 0.5 }}
    >
      <Typography component="h2" sx={{ fontSize: 16, fontWeight: 600 }}>
        New here?
      </Typography>
      <Typography sx={{ fontSize: 14, lineHeight: 1.5, color: COLORS.heroText }}>
        Look around in a practice family first. Log, race and try things out. Nothing you do there is saved.
      </Typography>
      <Button variant="outlined" onClick={() => void openTour()} sx={{ mt: 1.25 }}>
        Take the tour
      </Button>
    </Box>
  );
}
