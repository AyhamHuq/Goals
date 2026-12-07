import type { Trigger } from '../types';

/** Stub: the Sunday 18:00 recap email (Wave 2I). */
export const weeklyRecap: Trigger = {
  name: 'weekly_recap',
  due: () => false,
  build: async () => [],
};
