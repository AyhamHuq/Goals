import type { Trigger } from '../types';

/** Stub: learns usual_log_hour at 3 AM local (Wave 2G). */
export const usualHourNightly: Trigger = {
  name: 'usual_hour_nightly',
  due: () => false,
  build: async () => [],
};
