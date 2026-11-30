import { createTheme, alpha } from '@mui/material/styles';
import { COLORS, FONTS, RADII } from './tokens';

export { alpha };

/** The app's only theme: light, flat cards on a warm grey ground (see tokens.ts). */
export function createAppTheme() {
  return createTheme({
    palette: {
      mode: 'light',
      primary: { main: COLORS.ink, dark: COLORS.inkHover, light: COLORS.muted, contrastText: '#FFFFFF' },
      secondary: { main: COLORS.muted, contrastText: '#FFFFFF' },
      success: { main: COLORS.pace.on, light: COLORS.successTint.bg, dark: COLORS.successTint.fg, contrastText: '#FFFFFF' },
      warning: { main: COLORS.pace.close, light: COLORS.streak.bg, dark: COLORS.streak.fg, contrastText: '#FFFFFF' },
      error: { main: COLORS.pace.behind, light: COLORS.cheer.bg, dark: COLORS.danger, contrastText: '#FFFFFF' },
      info: { main: COLORS.link, light: COLORS.info.bg, dark: COLORS.info.fg, contrastText: '#FFFFFF' },
      background: { default: COLORS.bg, paper: COLORS.surface },
      text: { primary: COLORS.ink, secondary: COLORS.muted, disabled: COLORS.faint },
      divider: COLORS.border,
      action: { hover: alpha(COLORS.ink, 0.04), selected: alpha(COLORS.ink, 0.08) },
    },

    typography: {
      fontFamily: FONTS.body,
      h1: { fontFamily: FONTS.display, fontWeight: 600, letterSpacing: '-0.02em' },
      h2: { fontFamily: FONTS.display, fontWeight: 600, letterSpacing: '-0.02em' },
      h3: { fontFamily: FONTS.display, fontWeight: 600, letterSpacing: '-0.02em' },
      h4: { fontFamily: FONTS.display, fontWeight: 600, letterSpacing: '-0.02em', fontSize: '1.875rem', lineHeight: 1.1 },
      h5: { fontFamily: FONTS.display, fontWeight: 600, letterSpacing: '-0.02em', fontSize: '1.5rem' },
      h6: { fontWeight: 600, fontSize: '1.125rem', letterSpacing: 0 },
      subtitle1: { fontWeight: 600 },
      subtitle2: { fontWeight: 600 },
      body2: { color: COLORS.muted },
      caption: { fontWeight: 500 },
      button: { fontWeight: 600, letterSpacing: 0, textTransform: 'none' },
    },

    shape: { borderRadius: 14 },

    components: {
      MuiCssBaseline: {
        styleOverrides: {
          '*': { WebkitTapHighlightColor: 'transparent' },
          body: { backgroundColor: COLORS.bg, color: COLORS.ink },
          a: { color: COLORS.link },
          'a:hover': { color: COLORS.info.fg },
        },
      },

      MuiPaper: {
        styleOverrides: { root: { backgroundImage: 'none' } },
      },

      MuiCard: {
        defaultProps: { elevation: 0 },
        styleOverrides: {
          root: {
            border: `1px solid ${COLORS.border}`,
            borderRadius: RADII.card,
            boxShadow: 'none',
          },
        },
      },

      MuiButton: {
        defaultProps: { disableElevation: true },
        styleOverrides: {
          root: {
            borderRadius: RADII.pill,
            minHeight: 44,
            paddingLeft: 18,
            paddingRight: 18,
            fontWeight: 600,
          },
          sizeSmall: { minHeight: 36, paddingLeft: 14, paddingRight: 14, fontSize: 13 },
          sizeLarge: { minHeight: 52, fontSize: 16 },
          containedPrimary: {
            '&:hover': { backgroundColor: COLORS.inkHover },
            '&.Mui-disabled': { backgroundColor: COLORS.track, color: COLORS.faint },
          },
          outlined: {
            borderColor: COLORS.control,
            backgroundColor: COLORS.surface,
            color: COLORS.ink,
            '&:hover': { borderColor: COLORS.ink, backgroundColor: COLORS.surface },
          },
          text: { color: COLORS.ink },
        },
      },

      MuiIconButton: {
        styleOverrides: { root: { color: COLORS.ink } },
      },

      MuiLinearProgress: {
        styleOverrides: {
          root: { borderRadius: 4, height: 8, backgroundColor: COLORS.track },
          bar: { borderRadius: 4 },
        },
      },

      MuiChip: {
        styleOverrides: {
          root: { fontWeight: 600, fontSize: 13, borderRadius: RADII.pill },
        },
      },

      MuiDialog: {
        styleOverrides: {
          paper: { borderRadius: 24, boxShadow: '0 24px 64px rgba(59,56,51,0.18)' },
        },
      },

      MuiDialogTitle: {
        styleOverrides: { root: { fontWeight: 600, fontSize: 18 } },
      },

      MuiDrawer: {
        styleOverrides: { paper: { backgroundImage: 'none' } },
      },

      MuiBackdrop: {
        styleOverrides: {
          root: { '&:not(.MuiBackdrop-invisible)': { backgroundColor: 'rgba(59,56,51,0.32)' } },
        },
      },

      MuiTextField: {
        defaultProps: { variant: 'outlined' },
      },

      MuiOutlinedInput: {
        styleOverrides: {
          root: {
            borderRadius: RADII.input,
            backgroundColor: COLORS.surface,
            '& .MuiOutlinedInput-notchedOutline': { borderColor: COLORS.control },
            '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: COLORS.muted },
            '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: COLORS.ink, borderWidth: 2 },
          },
        },
      },

      MuiInputLabel: {
        styleOverrides: { root: { '&.Mui-focused': { color: COLORS.ink } } },
      },

      MuiTabs: {
        styleOverrides: { indicator: { backgroundColor: COLORS.ink } },
      },

      MuiTab: {
        styleOverrides: {
          root: {
            textTransform: 'none',
            fontWeight: 600,
            color: COLORS.muted,
            '&.Mui-selected': { color: COLORS.ink },
          },
        },
      },

      MuiSwitch: {
        styleOverrides: {
          switchBase: {
            '&.Mui-checked': {
              color: '#FFFFFF',
              '& + .MuiSwitch-track': { backgroundColor: COLORS.pace.on, opacity: 1 },
            },
          },
        },
      },

      MuiAvatar: {
        styleOverrides: { root: { fontWeight: 700, color: '#FFFFFF' } },
      },

      MuiAlert: {
        styleOverrides: { root: { borderRadius: RADII.input } },
      },

      MuiListItemButton: {
        styleOverrides: { root: { borderRadius: 12 } },
      },

      MuiSkeleton: {
        styleOverrides: { root: { backgroundColor: COLORS.track } },
      },

      MuiTooltip: {
        styleOverrides: { tooltip: { backgroundColor: COLORS.ink, fontSize: 12 } },
      },

      MuiSnackbarContent: {
        styleOverrides: { root: { backgroundColor: COLORS.ink, borderRadius: RADII.input } },
      },
    },
  });
}
