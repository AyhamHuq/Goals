export interface DefaultCategory {
  name: string;
  icon: string;
}

/** Categories every newly created group starts with (generic; the family seed has its own list). */
export const DEFAULT_CATEGORIES: readonly DefaultCategory[] = [
  { name: 'Fitness', icon: '🏋️' },
  { name: 'Health', icon: '❤️' },
  { name: 'Reading', icon: '📚' },
  { name: 'Learning', icon: '🎓' },
  { name: 'Professional Learning', icon: '💼' },
  { name: 'Mindfulness', icon: '🧘' },
];

/** Avatar colours handed out to members as they join a group. */
export const AVATAR_PALETTE = ['#1976d2', '#388e3c', '#d32f2f', '#7b1fa2', '#f57c00', '#0288d1'] as const;
