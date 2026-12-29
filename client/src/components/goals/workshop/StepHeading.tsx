import React from 'react';
import { Box, Typography } from '@mui/material';
import { COLORS, FONTS } from '../../../theme/tokens';

/** A step's title and the line under it. Focusable, so a new step can be announced. */
const StepHeading = React.forwardRef<HTMLHeadingElement, { title: string; subtitle?: string; desktop: boolean }>(
  function StepHeading({ title, subtitle, desktop }, ref) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
        <Typography
          ref={ref}
          tabIndex={-1}
          component={desktop ? 'h2' : 'h1'}
          sx={{
            m: 0,
            fontFamily: FONTS.display,
            fontSize: desktop ? 24 : 28,
            fontWeight: 600,
            letterSpacing: '-0.02em',
            lineHeight: 1.15,
            outline: 'none',
          }}
        >
          {title}
        </Typography>
        {subtitle && <Typography sx={{ fontSize: 15, color: COLORS.muted }}>{subtitle}</Typography>}
      </Box>
    );
  },
);

export default StepHeading;
