import React from 'react';
import { Box, Typography, useMediaQuery, useTheme } from '@mui/material';

/**
 * Full-screen gradient backdrop with the animated logo, matching the app's other full-screen
 * views so the sign-in flow feels like part of the same app. Safe-area padding keeps it usable in the
 * iOS home-screen PWA.
 */
export default function AuthShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('sm'));

  return (
    <Box
      sx={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'linear-gradient(160deg, #4834D4 0%, #6C5CE7 30%, #A29BFE 65%, #FF6B6B 100%)',
        p: 2,
        pt: 'max(24px, calc(24px + env(safe-area-inset-top, 0px)))',
        pb: 'max(32px, calc(32px + env(safe-area-inset-bottom, 0px)))',
        position: 'relative',
        overflow: 'hidden',
      }}
    >
      <Box
        sx={{
          position: 'absolute',
          top: '-20%',
          right: '-15%',
          width: '60vw',
          height: '60vw',
          maxWidth: 400,
          maxHeight: 400,
          borderRadius: '50%',
          border: '1px solid rgba(255,255,255,0.12)',
          pointerEvents: 'none',
        }}
      />
      <Box
        sx={{
          position: 'absolute',
          bottom: '-10%',
          left: '-10%',
          width: '50vw',
          height: '50vw',
          maxWidth: 350,
          maxHeight: 350,
          borderRadius: '50%',
          border: '1px solid rgba(255,255,255,0.08)',
          pointerEvents: 'none',
        }}
      />

      <Box
        sx={{
          width: '100%',
          maxWidth: 400,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          position: 'relative',
          zIndex: 1,
        }}
      >
        <Box
          sx={{
            width: 72,
            height: 72,
            mb: 2.5,
            borderRadius: '50%',
            background: 'rgba(255,255,255,0.18)',
            backdropFilter: 'blur(12px)',
            WebkitBackdropFilter: 'blur(12px)',
            border: '1.5px solid rgba(255,255,255,0.35)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: '0 8px 32px rgba(0,0,0,0.2)',
            fontSize: 36,
          }}
        >
          🎯
        </Box>

        <Typography
          variant={isMobile ? 'h4' : 'h3'}
          component="h1"
          align="center"
          sx={{
            fontWeight: 800,
            color: '#fff',
            letterSpacing: '-0.03em',
            mb: 0.75,
            textShadow: '0 2px 16px rgba(0,0,0,0.25)',
          }}
        >
          {title}
        </Typography>
        {subtitle && (
          <Typography
            variant="body1"
            align="center"
            sx={{
              color: 'rgba(255,255,255,0.85)',
              mb: 3,
              fontWeight: 500,
              letterSpacing: '-0.01em',
            }}
          >
            {subtitle}
          </Typography>
        )}

        {children}
      </Box>
    </Box>
  );
}
