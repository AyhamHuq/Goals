import React from 'react';
import { Box, Typography, Button } from '@mui/material';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutline';
import { usePractice } from '../practice/PracticeContext';
import { reportError } from '../utils/errorReporter';

interface State { hasError: boolean; message: string }

/** The way on after a crash. In practice that is out of it, which also puts a fresh app on screen. */
function WayOut() {
  const { on, leave } = usePractice();
  if (!on) return <Button variant="contained" onClick={() => window.location.reload()}>Reload page</Button>;
  return (
    <>
      <Typography variant="body2">
        This was only the practice family. Nothing in your own account has changed.
      </Typography>
      <Button variant="contained" onClick={() => void leave()}>Back to my account</Button>
    </>
  );
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    reportError({
      kind: 'render',
      message: error.message,
      stack: error.stack,
      componentStack: info.componentStack ?? undefined,
    });
  }

  render() {
    if (this.state.hasError) {
      return (
        <Box display="flex" flexDirection="column" alignItems="center" justifyContent="center"
          minHeight="60vh" gap={2} px={3} textAlign="center">
          <ErrorOutlineIcon sx={{ fontSize: 56, color: 'error.light' }} />
          <Typography variant="h6">Something went wrong</Typography>
          <Typography variant="body2" color="text.secondary">{this.state.message}</Typography>
          <WayOut />
        </Box>
      );
    }
    return this.props.children;
  }
}
