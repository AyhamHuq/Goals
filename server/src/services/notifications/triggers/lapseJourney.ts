import type { Trigger } from '../types';

/** Stub: the not-logging journey, days 3, 7 and 14 (Wave 2H). */
export const lapseJourney: Trigger = {
  name: 'lapse_journey',
  due: () => false,
  build: async () => [],
};
