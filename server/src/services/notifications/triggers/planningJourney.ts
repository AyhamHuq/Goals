import type { Trigger } from '../types';

/** Stub: the not-setting-goals journey (Wave 2H). */
export const planningJourney: Trigger = {
  name: 'planning_journey',
  due: () => false,
  build: async () => [],
};
