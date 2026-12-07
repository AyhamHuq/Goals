import type { Trigger } from '../types';

/** Stub: streak at risk at the group's close-out hour (Wave 2G). */
export const streakAtRisk: Trigger = {
  name: 'streak_at_risk',
  due: () => false,
  build: async () => [],
};
