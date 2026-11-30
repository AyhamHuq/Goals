import React from 'react';
import { Box, Typography } from '@mui/material';
import { COLORS, FONTS } from '../../theme/tokens';
import { LogoMark } from '../shell/icons';
import { PaceBar } from '../shared/ui';
import { useIsDesktop } from '../shell/shell';

/** Decorative preview for the desktop hero: two goals with the pace tick. */
function SamplePace() {
  const rows = [
    { title: 'Read 300 pages', note: '12 ahead', pct: 61, color: COLORS.pace.on },
    { title: 'Move 30 minutes a day', note: '55 min behind', pct: 51, color: COLORS.pace.close },
  ];
  return (
    <Box aria-hidden="true" sx={{ bgcolor: COLORS.surface, borderRadius: '20px', p: 2.5, display: 'flex', flexDirection: 'column', gap: 2, boxShadow: '0 1px 2px rgba(59,56,51,0.06)' }}>
      {rows.map((r) => (
        <Box key={r.title} sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', fontSize: 14 }}>
            <Box component="span" sx={{ fontWeight: 600 }}>{r.title}</Box>
            <Box component="span" sx={{ color: r.color, fontWeight: 600 }}>{r.note}</Box>
          </Box>
          <PaceBar pct={r.pct} color={r.color} tickPct={56.7} />
        </Box>
      ))}
    </Box>
  );
}

/**
 * Frame for the signed-out and onboarding screens. Phones get the logo, a title and the content
 * on the warm grey ground; desktops get a split view with an about panel on the left.
 * Safe-area padding keeps it usable in the iOS home-screen PWA.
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
  const isDesktop = useIsDesktop();

  const heading = (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
      <Typography component="h1" sx={{ fontFamily: FONTS.display, fontSize: isDesktop ? 28 : 32, fontWeight: 600, letterSpacing: '-0.02em', lineHeight: 1.1 }}>
        {title}
      </Typography>
      {subtitle && <Typography sx={{ fontSize: isDesktop ? 15 : 16, color: COLORS.muted, lineHeight: 1.4 }}>{subtitle}</Typography>}
    </Box>
  );

  const column = (
    <Box sx={{ width: '100%', maxWidth: 400, display: 'flex', flexDirection: 'column', gap: 3 }}>
      {!isDesktop && <LogoMark size={52} />}
      {heading}
      {children}
    </Box>
  );

  if (!isDesktop) {
    return (
      <Box
        sx={{
          minHeight: '100vh',
          bgcolor: COLORS.bg,
          display: 'flex',
          justifyContent: 'center',
          px: 3,
          pt: 'calc(56px + env(safe-area-inset-top, 0px))',
          pb: 'calc(32px + env(safe-area-inset-bottom, 0px))',
          boxSizing: 'border-box',
        }}
      >
        {column}
      </Box>
    );
  }

  return (
    <Box sx={{ minHeight: '100vh', display: 'flex', bgcolor: COLORS.bg }}>
      <Box
        component="section"
        aria-label="About Family Goals"
        sx={{ flex: '1 1 480px', minWidth: 0, bgcolor: COLORS.heroBg, p: 7, boxSizing: 'border-box', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 6 }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
          <LogoMark size={44} />
          <Typography component="span" sx={{ fontFamily: FONTS.display, fontSize: 20, fontWeight: 600 }}>
            Family Goals
          </Typography>
        </Box>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 4, maxWidth: 520 }}>
          <Typography component="p" sx={{ fontFamily: FONTS.display, fontSize: 48, fontWeight: 600, letterSpacing: '-0.03em', lineHeight: 1.05 }}>
            Track what matters, together.
          </Typography>
          <Typography sx={{ fontSize: 17, lineHeight: 1.5, color: '#5E584F' }}>
            Set monthly goals, log a little each day, and see at a glance whether everyone is on pace.
          </Typography>
          <SamplePace />
        </Box>
        <Typography sx={{ fontSize: 13, color: '#5E584F' }}>For families and close friends. Private to your group.</Typography>
      </Box>
      <Box sx={{ flex: '1 1 480px', minWidth: 0, px: 3, py: 7, boxSizing: 'border-box', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {column}
      </Box>
    </Box>
  );
}
