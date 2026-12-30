/** The admin panel's sections: one list drives the desktop tabs, the phone hub and the routes. */

export type SectionKey = 'insights' | 'people' | 'types' | 'seasons' | 'challenges' | 'reminders' | 'export';

export interface SectionDef {
  key: SectionKey;
  label: string;
  /** Line under the name on the phone hub */
  blurb: string;
  /** SVG path (24x24, stroked) */
  icon: string;
}

/** Desktop tab order. */
export const SECTIONS: SectionDef[] = [
  { key: 'insights', label: 'Insights', blurb: 'Progress, activity and who might need a nudge', icon: 'M4 20V10M10 20V4M16 20v-7M22 20H2' },
  { key: 'people', label: 'Members', blurb: 'Join requests, invite link, admins', icon: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3 20c.7-3.4 3.2-5 6-5s5.3 1.6 6 5M17 11a2.5 2.5 0 1 0 0-5M17 14c2.4 0 4.2 1.6 4.6 4' },
  { key: 'types', label: 'Goal types', blurb: 'Approved types and units, and what is waiting', icon: 'M4 6h16M4 12h16M4 18h10' },
  { key: 'seasons', label: 'Seasons', blurb: 'Dates the whole group shares, like Ramadan', icon: 'M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z' },
  { key: 'challenges', label: 'Challenges', blurb: 'Start, track and award gift card challenges', icon: 'M3 8h18v13H3zM12 8v13M3 12h18' },
  { key: 'reminders', label: 'Reminders', blurb: 'Daily reminders and who has them on', icon: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0' },
  { key: 'export', label: 'Export', blurb: 'Download CSVs of goals and activity', icon: 'M12 4v11M7 10l5 5 5-5M5 20h14' },
];

/** The phone hub lists Challenges second, right after Insights. */
export const HUB_ORDER: SectionKey[] = ['insights', 'challenges', 'people', 'types', 'seasons', 'reminders', 'export'];

export const sectionDef = (key: SectionKey): SectionDef => SECTIONS.find((s) => s.key === key) as SectionDef;
export const sectionPath = (key: SectionKey): string => `/members/${key}`;
export const isSectionKey = (value: string | undefined): value is SectionKey => SECTIONS.some((s) => s.key === value);

export interface ManageCounts {
  members: number;
  goalTypes: number;
  challenge: number;
  total: number;
}

/** What is waiting on the admin in a section (shown as a chip). */
export function sectionCount(key: SectionKey, counts: ManageCounts): number {
  if (key === 'people') return counts.members;
  if (key === 'types') return counts.goalTypes;
  if (key === 'challenges') return counts.challenge;
  return 0;
}
