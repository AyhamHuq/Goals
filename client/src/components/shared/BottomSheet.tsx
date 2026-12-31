import React from 'react';
import { Drawer, Dialog, Box } from '@mui/material';
import { COLORS } from '../../theme/tokens';
import { useIsDesktop } from '../shell/shell';

interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  /** Max height on phones as vh (0–100). Default 92 */
  maxHeightVh?: number;
  /** Desktop dialog max width. Default 'sm' */
  maxWidth?: 'xs' | 'sm' | 'md';
  /** Accessible name for the sheet */
  ariaLabel?: string;
  /** The name the tour points at it by (data-tour) */
  tour?: string;
}

/**
 * A bottom sheet on phones (with a drag handle) and a centred dialog on desktop,
 * matching the app shell's breakpoint.
 */
export default function BottomSheet({
  open,
  onClose,
  children,
  maxHeightVh = 92,
  maxWidth = 'sm',
  ariaLabel,
  tour,
}: BottomSheetProps) {
  const isDesktop = useIsDesktop();

  if (!isDesktop) {
    return (
      <Drawer
        anchor="bottom"
        open={open}
        onClose={onClose}
        PaperProps={{
          role: 'dialog',
          'aria-label': ariaLabel,
          ...{ 'data-tour': tour },
          sx: {
            borderTopLeftRadius: 28,
            borderTopRightRadius: 28,
            maxHeight: `${maxHeightVh}vh`,
            maxWidth: 560,
            mx: 'auto',
            pb: 'env(safe-area-inset-bottom, 0px)',
          },
        }}
      >
        <Box display="flex" justifyContent="center" pt={1.5} pb={0.5} flexShrink={0}>
          <Box sx={{ width: 40, height: 4, borderRadius: 2, bgcolor: COLORS.control }} />
        </Box>
        <Box sx={{ overflow: 'auto', flex: 1 }}>{children}</Box>
      </Drawer>
    );
  }

  return (
    <Dialog open={open} onClose={onClose} maxWidth={maxWidth} fullWidth aria-label={ariaLabel} PaperProps={{ ...{ 'data-tour': tour } }}>
      {children}
    </Dialog>
  );
}
