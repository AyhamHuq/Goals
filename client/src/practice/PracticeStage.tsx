import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Box, ButtonBase, GlobalStyles, Theme, ThemeProvider } from '@mui/material';
import { COLORS, FONTS } from '../theme/tokens';
import { closeTopModal, PRACTICE_BAR_HEIGHT, PracticeStageContext, PracticeStageControls, topModal } from './stage';
import { tabAcross } from './tabOrder';

/*
 * What is different on screen while practice is on: the bar, room for it, and sheets that leave it
 * (and the tour's card) within reach.
 *
 * An open MUI sheet keeps focus inside itself and puts aria-hidden on everything beside it, so
 * someone on a keyboard or a screen reader could reach neither. Three things change that, and only
 * here: sheets no longer pull focus back (the theme below), the layer above them takes off the
 * aria-hidden it is given, and Tab goes round the sheet and that layer.
 */

const practiceTheme = (theme: Theme): Theme => ({
  ...theme,
  components: { ...theme.components, MuiModal: { defaultProps: { disableEnforceFocus: true } } },
});

const styles = (
  <GlobalStyles
    styles={{
      ':root': { '--app-top': `${PRACTICE_BAR_HEIGHT}px` },
      // A dialog that fills the phone starts below the bar; a sheet never reaches under it
      '.MuiDialog-root, .MuiDrawer-root': { top: 'var(--app-top) !important' },
      // The tour's card needs its place over a sheet, and a phone's keyboard (--view-bottom) under it
      '.MuiDrawer-paperAnchorBottom': {
        bottom: 'var(--view-bottom, 0px) !important',
        maxHeight: 'calc(100% - var(--tour-room, calc(var(--app-top) + 16px)) - var(--view-bottom, 0px)) !important',
      },
      // Or the first field of a form would be under the card, with no way to scroll it out
      '.MuiDialog-paperFullScreen': { paddingTop: 'var(--tour-form-top, 0px) !important' },
      // "Progress logged" would come up over the top of Today, on what the next step is about
      '.MuiSnackbar-root.MuiSnackbar-root.MuiSnackbar-root': { top: 'auto !important', bottom: '10px !important', pointerEvents: 'none' },
    }}
  />
);

function PracticeBar({ onLeave }: { onLeave: () => void }) {
  return (
    <Box
      component="section"
      aria-label="Practice"
      sx={{
        position: 'fixed',
        // Where the visible part of the page starts: a phone keyboard can push the page up
        top: 'var(--view-top, 0px)',
        left: 0,
        right: 0,
        // On a phone, a page too wide for the screen widens what is pinned to it: Leave stays in view
        maxWidth: '100vw',
        zIndex: 1460,
        minHeight: PRACTICE_BAR_HEIGHT,
        pt: 'env(safe-area-inset-top, 0px)',
        pl: 'max(20px, env(safe-area-inset-left, 0px))',
        pr: 1,
        bgcolor: COLORS.info.bg,
        color: COLORS.info.fg,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 1.5,
        fontFamily: FONTS.body,
        fontSize: 13,
        fontWeight: 600,
      }}
    >
      <span>Practice family. Nothing here is saved.</span>
      <ButtonBase
        onClick={onLeave}
        sx={{
          height: PRACTICE_BAR_HEIGHT,
          px: 1.5,
          font: 'inherit',
          textDecoration: 'underline',
          textUnderlineOffset: '3px',
          borderRadius: '8px',
          '&.Mui-focusVisible': { outline: `2px solid ${COLORS.info.fg}`, outlineOffset: -4 },
        }}
      >
        Leave
      </ButtonBase>
    </Box>
  );
}

/** A box beside the app that sheets cannot hide. */
function makeHost(): HTMLElement {
  const host = document.createElement('div');
  host.id = 'practice-host';
  return host;
}

export function PracticeStage({ onLeave, children }: { onLeave: () => void; children: React.ReactNode }) {
  const [host] = useState(makeHost);
  const reach = useRef<HTMLElement | null | 'page'>('page');

  useLayoutEffect(() => {
    document.body.prepend(host);
    const unhide = new MutationObserver(() => {
      if (host.hasAttribute('aria-hidden')) host.removeAttribute('aria-hidden');
    });
    unhide.observe(host, { attributes: true, attributeFilter: ['aria-hidden'] });
    return () => {
      unhide.disconnect();
      host.remove();
    };
  }, [host]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const modal = topModal();
      if (event.key === 'Escape' && modal && host.contains(event.target as Node)) {
        closeTopModal();
        return;
      }
      if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return;
      // A menu closes on Tab by itself
      if (modal?.classList.contains('MuiPopover-root')) return;
      const area = modal ?? reach.current;
      if (area === 'page') return;
      if (tabAcross(area ? [host, area] : [host], event.shiftKey)) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [host]);

  const stage = useMemo<PracticeStageControls>(() => ({ host, setReach: (to) => { reach.current = to; } }), [host]);

  return (
    <PracticeStageContext.Provider value={stage}>
      <ThemeProvider theme={practiceTheme}>
        <>
          {styles}
          {createPortal(<PracticeBar onLeave={onLeave} />, host)}
          <Box sx={{ pt: 'var(--app-top)' }}>{children}</Box>
        </>
      </ThemeProvider>
    </PracticeStageContext.Provider>
  );
}
