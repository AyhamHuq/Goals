import type { GoalType } from '../types';

/** A unit a seeded category starts with. The main unit is `to_base: 1`; the rest have no rate yet. */
export interface SeedUnit {
  name: string;
  to_base: number | null;
  is_main: boolean;
}

/** A category (goal type) to create, with its units (main unit first). */
export interface SeedCategory {
  name: string;
  /** Icon key (see ARCHITECTURE.md, "Goal types"), not an emoji */
  icon: string;
  goal_type: GoalType;
  units: readonly SeedUnit[];
}

export const mainUnit = (name: string): SeedUnit => ({ name, to_base: 1, is_main: true });
export const plainUnit = (name: string): SeedUnit => ({ name, to_base: null, is_main: false });

export type DefaultCategory = SeedCategory;

/** Categories every newly created group starts with (generic; the family seed has its own list). */
export const DEFAULT_CATEGORIES: readonly DefaultCategory[] = [
  { name: 'Fitness', icon: 'pulse', goal_type: 'accumulation', units: [mainUnit('minutes')] },
  { name: 'Health', icon: 'heart', goal_type: 'accumulation', units: [mainUnit('days')] },
  { name: 'Reading', icon: 'bookmark', goal_type: 'accumulation', units: [mainUnit('pages')] },
  { name: 'Learning', icon: 'cap', goal_type: 'accumulation', units: [mainUnit('minutes')] },
  {
    name: 'Professional Learning',
    icon: 'case',
    goal_type: 'accumulation',
    units: [mainUnit('hours')],
  },
  { name: 'Mindfulness', icon: 'leaf', goal_type: 'accumulation', units: [mainUnit('minutes')] },
];

/** The types the family seed and the demo seed create (the original group's categories). */
export const FAMILY_CATEGORIES: readonly SeedCategory[] = [
  { name: 'Weight Loss', icon: 'scale', goal_type: 'measurement', units: [mainUnit('lbs')] },
  {
    name: 'Arabic Learning',
    icon: 'speech',
    goal_type: 'accumulation',
    units: [mainUnit('lectures')],
  },
  { name: 'Fitness', icon: 'pulse', goal_type: 'accumulation', units: [mainUnit('minutes')] },
  { name: 'Quran', icon: 'book', goal_type: 'accumulation', units: [mainUnit('pages')] },
  {
    name: 'Professional Learning',
    icon: 'case',
    goal_type: 'accumulation',
    units: [mainUnit('hours')],
  },
];

/** Avatar colours handed out to members as they join a group. */
export const AVATAR_PALETTE = [
  '#1976d2',
  '#388e3c',
  '#d32f2f',
  '#7b1fa2',
  '#f57c00',
  '#0288d1',
] as const;
