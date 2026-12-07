import type { Trigger } from '../types';

/** Stub: who in the family finished today, 19:00 local (Wave 2I). */
export const familyFinishes: Trigger = {
  name: 'family_finishes',
  due: () => false,
  build: async () => [],
};
