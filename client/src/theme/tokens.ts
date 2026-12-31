// Design tokens from the "Goals app redesign" canvas: a calm, pace-first look on a warm grey ground.
// Components read these (or the MUI theme built from them) instead of hard-coding colours.

export const COLORS = {
  bg: '#F4F4F0',
  surface: '#FFFFFF',
  border: '#E3E3DD',
  divider: '#EFEFEA',
  control: '#DCD9D1',
  ink: '#3B3833',
  inkHover: '#1F1D1A',
  muted: '#6A645B',
  faint: '#9A948A',
  track: '#EBEBE6',
  segBg: '#E9E7E1',
  inputBg: '#FAFAF8',
  heroBg: '#ECE8E0',
  /** Quiet text on heroBg, where muted is too light */
  heroText: '#5A554D',
  link: '#2B59E0',

  pace: {
    on: '#1F7A4D',
    close: '#9A5B00',
    behind: '#C2410C',
  },

  successTint: { bg: '#E6F3EC', fg: '#1F5E3D', border: '#BFE0CD', dot: '#7FD1A8' },
  streak: { bg: '#FBEFE2', fg: '#8A4A00' },
  challenge: { bg: '#FBF3E6', border: '#EEDDC2', label: '#7A6648', bar: '#C98A3A', track: '#EEDFC8', icon: '#7A4F12' },
  cheer: { bg: '#FDF1EB', border: '#F3D3C3', fg: '#B23A0A' },
  info: { bg: '#EEF2FD', fg: '#1E44B8' },
  danger: '#B42318',
} as const;

export const FONTS = {
  body: '"Inter", system-ui, -apple-system, "Segoe UI", sans-serif',
  display: '"Space Grotesk", "Inter", system-ui, sans-serif',
} as const;

export const RADII = {
  card: '20px',
  panel: '22px',
  input: '14px',
  pill: '999px',
} as const;

/** Uppercase section label ("YOUR GOALS", "ENTRIES") used across screens. */
export const SECTION_LABEL_SX = {
  m: 0,
  fontSize: 13,
  fontWeight: 600,
  color: COLORS.muted,
  textTransform: 'uppercase',
  letterSpacing: '0.08em',
} as const;

/** Small uppercase eyebrow above a title ("QURAN · NOVEMBER"). */
export const EYEBROW_SX = {
  fontSize: 12,
  fontWeight: 600,
  color: COLORS.muted,
  textTransform: 'uppercase',
  letterSpacing: '0.06em',
} as const;

/** Tint (background) and ink (icon colour) for each goal type icon key. */
export const TYPE_TINTS: Record<string, { tint: string; ink: string }> = {
  book: { tint: '#E6F3EC', ink: '#1F5E3D' },
  pulse: { tint: '#FDF1EB', ink: '#9A3412' },
  speech: { tint: '#EEF2FD', ink: '#1E44B8' },
  scale: { tint: '#F0EEE8', ink: '#3B3833' },
  case: { tint: '#F3EEF9', ink: '#5B3E8A' },
  bookmark: { tint: '#FBF3E6', ink: '#7A4F12' },
  leaf: { tint: '#E9F4F1', ink: '#1F5E52' },
  wave: { tint: '#EEF2FD', ink: '#1E44B8' },
  star: { tint: '#EEF2FD', ink: '#1E44B8' },
  // Not in the canvas (it has no Health or Learning sample): picked to sit with the rest
  heart: { tint: '#FBEAF0', ink: '#9D2A57' },
  cap: { tint: '#EAF0F8', ink: '#2A4F7A' },
};

/** A goal (or its type or unit) waiting for an admin: amber, dashed on the card. */
export const WAITING = {
  bg: '#FBF3E6',
  fg: '#7A4F12',
  /** Dashed card border */
  border: '#D9C7A6',
  /** Border of the approval notice */
  noticeBorder: '#EEDDC2',
  noticeFg: '#5E4318',
  /** Light stripe of the striped, empty progress track */
  stripe: '#F4F2ED',
} as const;

/** A goal an admin did not approve: rose. */
export const REJECTED = {
  bg: '#FDF1EB',
  fg: '#A3330B',
  border: '#F0CDBB',
  /** Background of the admin's quoted note */
  quote: '#F7F5F0',
} as const;

/** White card with a hairline border, the basic surface of every screen. */
export const CARD_SX = {
  bgcolor: COLORS.surface,
  border: `1px solid ${COLORS.border}`,
  borderRadius: RADII.card,
} as const;
