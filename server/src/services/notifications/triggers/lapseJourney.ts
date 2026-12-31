import { addDays, appToday } from '../../appClock';
import { daysQuiet, lastActiveDate } from '../activity';
import { compose } from '../composer';
import { lapseEmail } from '../emails';
import { goalFacts, pickFocusGoal } from '../facts';
import type { Message, Trigger } from '../types';
import { checkInHour, pauseReminders, smallStepFor, amountLabel } from './journeyQueries';

/**
 * The not-logging journey, in the "welcome_back" category. Quiet days are whole days since the
 * member's last active day (a log or a close-out) on the group's clock; a member who never logged
 * is the planning journey's, not this one's.
 *
 *   quiet days   step
 *   3-6          push  lapse_d3   "Pick up where you left off", with the smallest log
 *   7-13         email lapse_d7
 *   14 and up    email lapse_d14, then reminders_paused_at is set and the journey goes silent
 *
 * Everything goes out at the member's check-in hour (their usual log hour with smart timing, else
 * their reminder hour). The windows use >= rather than ==, so a member who was quiet while the
 * server was down still gets their step once; only the latest step is ever built, so a late run
 * never sends an earlier step after a later one. Dedupe keys name the lapse by its first quiet
 * day, `lapse:<last active day + 1>:d3|d7|d14`, so each step goes out once per lapse and a new
 * lapse (after the next log) starts afresh.
 *
 * The pause (`users.reminders_paused_at`) is set in build() when the day-14 step is due, before
 * deliver() runs, because build() can't see the outcome. That means a day-14 email that fails to
 * send is not retried, and a member who turned this email off is paused anyway: after day 14 we
 * go quiet either way. Any log clears the pause (routes/progress.ts).
 */

type Step = 'd3' | 'd7' | 'd14';

/** The step a member who has been quiet for `quiet` whole days is on, null before the first. */
export function lapseStepFor(quiet: number): Step | null {
  if (quiet >= 14) return 'd14';
  if (quiet >= 7) return 'd7';
  if (quiet >= 3) return 'd3';
  return null;
}

export const lapseJourney: Trigger = {
  name: 'lapse_journey',

  due: (user) => !user.remindersPausedAt && user.localHour === checkInHour(user),

  async build(user, now): Promise<Message[]> {
    const today = appToday(now);
    const lastActive = await lastActiveDate(user.id, user.localDate);
    const quiet = daysQuiet(lastActive, today);
    if (lastActive === null || quiet === null) return [];

    const step = lapseStepFor(quiet);
    if (!step) return [];

    const dedupeKey = `lapse:${addDays(lastActive, 1)}:${step}`;
    const goals = await goalFacts(user.id, today, { memberDay: user.localDate });
    const quick = smallStepFor(goals, pickFocusGoal(goals));

    if (step === 'd3') {
      const composed = compose('lapse_d3', { localDate: today, quick });
      return [
        {
          kind: 'lapse_d3',
          channel: 'push',
          dedupeKey,
          sentFor: user.localDate,
          ...composed,
        },
      ];
    }

    const email = lapseEmail({
      userId: user.id,
      step,
      name: user.displayName,
      goals,
      ...(quick ? { smallStep: amountLabel(quick.amount, quick.unit) } : {}),
    });

    if (step === 'd14') await pauseReminders(user.id, now);

    return [
      {
        kind: step === 'd7' ? 'lapse_d7' : 'lapse_d14',
        channel: 'email',
        dedupeKey,
        sentFor: user.localDate,
        title: email.subject,
        body: email.text.split('\n')[0],
        url: '/',
        email,
      },
    ];
  },
};
