import type { Trigger } from '../types';
import { familyFinishes } from './familyFinishes';
import { lapseJourney } from './lapseJourney';
import { paceCheckin } from './paceCheckin';
import { planningJourney } from './planningJourney';
import { streakAtRisk } from './streakAtRisk';
import { usualHourNightly } from './usualHourNightly';
import { weeklyRecap } from './weeklyRecap';

/**
 * Every scheduled trigger the planner runs, in order. Each trigger lives in its own file in this
 * folder. The journeys come before the daily check-in so a lapsing member gets the journey's
 * message, not a pace check-in.
 */
export const triggers: readonly Trigger[] = [
  usualHourNightly,
  lapseJourney,
  planningJourney,
  paceCheckin,
  streakAtRisk,
  familyFinishes,
  weeklyRecap,
];
