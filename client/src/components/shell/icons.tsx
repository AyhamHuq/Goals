import React from 'react';
import { COLORS, TYPE_TINTS } from '../../theme/tokens';

// Line icons from the redesign canvas. They draw in currentColor and are decorative
// (aria-hidden): the control around them carries the accessible name.

interface IconProps {
  size?: number;
  strokeWidth?: number;
}

function Svg({ size = 22, strokeWidth = 2, children }: IconProps & { children: React.ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export const TodayIcon = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="8" />
    <circle cx="12" cy="12" r="3" />
  </Svg>
);

export const FamilyIcon = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="9" cy="8" r="3.2" />
    <path d="M3.5 19c.6-3 3-4.8 5.5-4.8s4.9 1.8 5.5 4.8" />
    <circle cx="17" cy="9" r="2.5" />
    <path d="M16 14.3c2.3 0 4 1.5 4.5 4" />
  </Svg>
);

export const CalendarIcon = (p: IconProps) => (
  <Svg {...p}>
    <rect x="4" y="5" width="16" height="15" rx="2" />
    <path d="M4 10h16M9 3v4M15 3v4" />
  </Svg>
);

export const MoonIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z" />
  </Svg>
);

export const ShieldIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6l7-3z" />
  </Svg>
);

export const BellIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15L6 16z" />
    <path d="M10 20a2 2 0 0 0 4 0" />
  </Svg>
);

export const CompassIcon = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M15.5 8.5l-2 5-5 2 2-5z" />
  </Svg>
);

export const SignOutIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M10 5H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h4" />
    <path d="M15 8l4 4-4 4M19 12H10" />
  </Svg>
);

export const PlusIcon = (p: IconProps) => (
  <Svg strokeWidth={2.2} {...p}>
    <path d="M12 5v14M5 12h14" />
  </Svg>
);

export const CheckIcon = (p: IconProps) => (
  <Svg strokeWidth={2.4} {...p}>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </Svg>
);

export const BackIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M15 5l-7 7 7 7" />
  </Svg>
);

export const ChevronRightIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M9 5l7 7-7 7" />
  </Svg>
);

export const FlagIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M6 21V4h12l-2.5 4.5L18 13H6" />
  </Svg>
);

export const EyeIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
    <circle cx="12" cy="12" r="2.8" />
  </Svg>
);

export const SplitIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 4v7l-5 7M12 11l5 7M5 20h4M15 20h4" />
  </Svg>
);

export const EditIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 20h4L19 9l-4-4L4 16v4z" />
    <path d="M13.5 6.5l4 4" />
  </Svg>
);

export const TrashIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
  </Svg>
);

export const CloseIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M6 6l12 12M18 6L6 18" />
  </Svg>
);

export const FlameIcon = (p: IconProps) => (
  <Svg strokeWidth={2.2} {...p}>
    <path d="M12 3c1 4 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5.3 1.6 1.2 2.5 2 2.5 0-3-1-5 1-8z" />
  </Svg>
);

export const GiftIcon = (p: IconProps) => (
  <Svg strokeWidth={2.2} {...p}>
    <rect x="3" y="8" width="18" height="13" rx="2" />
    <path d="M12 8v13M3 12h18M12 8c-2-4-6-4-6-1s6 1 6 1zm0 0c2-4 6-4 6-1s-6 1-6 1z" />
  </Svg>
);

export const MoreIcon = ({ size = 20 }: IconProps) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
    <circle cx="5" cy="12" r="1.8" />
    <circle cx="12" cy="12" r="1.8" />
    <circle cx="19" cy="12" r="1.8" />
  </svg>
);

export function HeartIcon({ size = 16, filled = false }: IconProps & { filled?: boolean }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke={filled ? 'none' : 'currentColor'}
      strokeWidth={2}
      aria-hidden="true"
      focusable="false"
    >
      <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" />
    </svg>
  );
}

export const GoogleIcon = (p: IconProps) => (
  <Svg size={18} {...p}>
    <path d="M20.5 12.2c0-.6-.1-1.2-.2-1.7H12v3.3h4.8a4.2 4.2 0 0 1-1.8 2.7" />
    <path d="M15 16.5A6 6 0 0 1 6.3 13.9" />
    <path d="M6.3 10.1A6 6 0 0 1 16 7.6" />
    <path d="M6.3 13.9a6 6 0 0 1 0-3.8" />
  </Svg>
);

export const ClockIcon = (p: IconProps) => (
  <Svg strokeWidth={2.2} {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </Svg>
);

export const InfoIcon = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 11v5M12 8v.5" />
  </Svg>
);

export const LockIcon = (p: IconProps) => (
  <Svg strokeWidth={2.2} {...p}>
    <rect x="5" y="11" width="14" height="9" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </Svg>
);

/** Goal type icon keys (categories.icon) and the line each one draws, from the redesign canvas. */
export const TYPE_ICONS: Record<string, { label: string; d: string }> = {
  book: { label: 'Book', d: 'M4 5h6a2 2 0 0 1 2 2v12a2 2 0 0 0-2-2H4zM20 5h-6a2 2 0 0 0-2 2v12a2 2 0 0 1 2-2h6z' },
  pulse: { label: 'Activity', d: 'M3 12h4l3-7 4 14 3-7h4' },
  speech: { label: 'Speech', d: 'M4 5h16v10H9l-5 4z' },
  scale: { label: 'Scale', d: 'M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM9 10a4 4 0 0 1 6 0l-3 2' },
  case: { label: 'Briefcase', d: 'M3 8h18v12H3zM9 8V5h6v3' },
  bookmark: { label: 'Bookmark', d: 'M6 4h12v16l-6-4-6 4z' },
  leaf: { label: 'Leaf', d: 'M5 19C5 11 11 5 19 5c0 8-6 14-14 14zM5 19l7-7' },
  wave: { label: 'Waves', d: 'M3 10c3-3 6 3 9 0s6 3 9 0M3 16c3-3 6 3 9 0s6 3 9 0' },
  star: { label: 'Star', d: 'M12 4l2.5 5 5.5.8-4 3.9.9 5.5-4.9-2.6-4.9 2.6.9-5.5-4-3.9 5.5-.8z' },
  heart: { label: 'Heart', d: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z' },
  cap: { label: 'Cap', d: 'M2 9l10-4 10 4-10 4zM6 11v5c0 1.2 2.7 2.5 6 2.5s6-1.3 6-2.5v-5' },
};

/** Icon keys in the order the picker lists them. */
export const TYPE_ICON_KEYS = Object.keys(TYPE_ICONS);

/** The line icon for a goal type's icon key (star when unknown). Decorative. */
export function TypeIcon({ icon, size = 20 }: { icon: string | null | undefined; size?: number }) {
  const def = (icon && TYPE_ICONS[icon]) || TYPE_ICONS.star;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={def.d} />
    </svg>
  );
}

/** A goal type's icon on its tinted rounded square. */
export function TypeBadge({ icon, size = 36 }: { icon: string | null | undefined; size?: number }) {
  const tint = (icon && TYPE_TINTS[icon]) || TYPE_TINTS.star;
  return (
    <span
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        flexShrink: 0,
        borderRadius: Math.round(size / 3),
        background: tint.tint,
        color: tint.ink,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <TypeIcon icon={icon} size={Math.round(size * 0.55)} />
    </span>
  );
}

/** The app mark: a progress bar with a pace tick, in a white rounded tile. */
export function LogoMark({ size = 36 }: { size?: number }) {
  const inner = Math.round(size * 0.6);
  return (
    <span
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        flexShrink: 0,
        borderRadius: Math.round(size / 3),
        background: COLORS.surface,
        border: `1px solid ${COLORS.border}`,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        boxSizing: 'border-box',
      }}
    >
      <svg width={inner} height={inner} viewBox="0 0 30 30" fill="none">
        <rect x="4" y="13" width="22" height="4" rx="2" fill="#E6E3DC" />
        <rect x="4" y="13" width="14" height="4" rx="2" fill={COLORS.pace.on} />
        <rect x="16" y="8" width="2.4" height="14" rx="1.2" fill={COLORS.ink} />
      </svg>
    </span>
  );
}
