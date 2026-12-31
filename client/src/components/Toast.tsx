import React, { createContext, useContext, useState, useCallback } from 'react';
import { Snackbar, Box, Typography } from '@mui/material';
import { COLORS } from '../theme/tokens';

type Severity = 'success' | 'error' | 'info' | 'warning';

interface ToastOptions {
  message: string;
  severity?: Severity;
  duration?: number;
}

interface ToastContextValue {
  showToast: (opts: ToastOptions) => void;
}

const ToastContext = createContext<ToastContextValue>({ showToast: () => {} });

/** Small dot that tells the kinds of message apart on the ink pill. */
const TOAST_DOT: Record<Severity, string> = {
  success: COLORS.successTint.dot,
  error: '#F4A582',
  info: '#FFFFFF',
  warning: '#F2C46D',
};

function CustomToast({ message, severity = 'success', onClose }: ToastOptions & { onClose: () => void }) {
  return (
    <Box
      onClick={onClose}
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1.25,
        px: 2,
        py: 1.25,
        borderRadius: '999px',
        bgcolor: COLORS.ink,
        color: '#FFFFFF',
        boxShadow: '0 8px 24px rgba(59,56,51,0.25)',
        maxWidth: 340,
        cursor: 'pointer',
      }}
    >
      <Box component="span" aria-hidden="true" sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: TOAST_DOT[severity], flexShrink: 0 }} />
      <Typography component="span" sx={{ fontSize: 14, fontWeight: 600, lineHeight: 1.35 }}>
        {message}
      </Typography>
    </Box>
  );
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [opts, setOpts] = useState<ToastOptions>({ message: '', severity: 'success' });

  const showToast = useCallback((o: ToastOptions) => {
    setOpts(o);
    setOpen(true);
  }, []);

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <Snackbar
        open={open}
        autoHideDuration={opts.duration ?? 3000}
        onClose={() => setOpen(false)}
        anchorOrigin={{ vertical: 'top', horizontal: 'center' }}
        sx={{
          top: {
            xs: 'calc(env(safe-area-inset-top, 0px) + var(--app-top, 0px) + 16px) !important',
            sm: 'calc(var(--app-top, 0px) + 16px) !important',
          },
        }}
      >
        <Box>
          <CustomToast {...opts} onClose={() => setOpen(false)} />
        </Box>
      </Snackbar>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}
