import { useOutletContext } from 'react-router-dom';
import { useMediaQuery, useTheme } from '@mui/material';

/** Things a page can ask the app shell (Layout) to do. */
export interface ShellActions {
  openNewGoal: () => void;
  openProfile: () => void;
  openNotifications: () => void;
}

const noop = () => {};

/** Shell actions from Layout's <Outlet context>; no-ops when a page renders on its own (tests). */
export function useShell(): ShellActions {
  return useOutletContext<ShellActions | undefined>() ?? {
    openNewGoal: noop,
    openProfile: noop,
    openNotifications: noop,
  };
}

/** Sidebar layout from MUI's md breakpoint (900px); below it, the phone layout with bottom tabs. */
export function useIsDesktop(): boolean {
  const theme = useTheme();
  return useMediaQuery(theme.breakpoints.up('md'));
}
