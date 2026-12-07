import type { Trigger } from '../types';

/** Stub: pace check-in at the member's check-in hour (Wave 2G). */
export const paceCheckin: Trigger = {
  name: 'pace_checkin',
  due: () => false,
  build: async () => [],
};
