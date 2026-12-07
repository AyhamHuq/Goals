import { appHour } from './appClock';
import { transitionExpiredChallenges } from './challengeService';

/**
 * The default hour (on the member's clock) of the "day is about to close" reminder. The hour is now
 * `groups.closeout_hour` (this is its column default); the streak-at-risk trigger reads it from there.
 */
export const CLOSEOUT_HOUR = 21;

/**
 * The hourly job, on the group's clock. The daily reminder and the close-out nudge are not here any
 * more: they are the planner's pace check-in and streak-at-risk triggers (services/notifications).
 */
export async function runHourly(now: Date = new Date()): Promise<void> {
  // Challenges that ended yesterday move to judging just after midnight
  if (appHour(now) === 0) await transitionExpiredChallenges();
}
