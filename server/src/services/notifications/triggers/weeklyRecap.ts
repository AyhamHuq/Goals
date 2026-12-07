import { addDays, appToday } from '../../appClock';
import { joinNames } from '../composer';
import { recapEmail } from '../emails';
import { familyFinishes, goalFacts, streakFacts } from '../facts';
import type { Message, Trigger } from '../types';
import { cheerNames, loggedDays, recapAlreadySent, recapSettings, type LoggedDay } from './recapQueries';

/** The recap goes out on Sunday at this hour on the member's own clock. */
export const WEEKLY_RECAP_HOUR = 18;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const utcDay = (date: string) => new Date(`${date}T00:00:00Z`);
const monthDay = (date: string) => `${MONTHS[utcDay(date).getUTCMonth()]} ${utcDay(date).getUTCDate()}`;

/** "Nov 9 – 15" inside one month, "Nov 30 – Dec 6" across two (an en dash). */
export function weekLabel(start: string, end: string): string {
  const sameMonth = start.slice(0, 7) === end.slice(0, 7);
  return `${monthDay(start)} – ${sameMonth ? utcDay(end).getUTCDate() : monthDay(end)}`;
}

/**
 * The week's busiest day, when one stands out: the most logs, at least two, and no tie. Nothing
 * otherwise (a flat week has no best day, and the email just leaves the line out).
 */
export function bestDayOf(days: readonly LoggedDay[]): { day: string; note: string } | undefined {
  let best: LoggedDay | undefined;
  let tied = false;
  for (const d of days) {
    if (!best || d.entries > best.entries) {
      best = d;
      tied = false;
    } else if (d.entries === best.entries) {
      tied = true;
    }
  }
  if (!best || tied || best.entries < 2) return undefined;
  return { day: WEEKDAYS[utcDay(best.day).getUTCDay()], note: `${best.entries} logs, your busiest day of the week.` };
}

/** The group's week in plain sentences: who finished a goal and who cheered the member on. Never who has not logged. */
async function familySentences(groupId: string, userId: string, start: string, end: string): Promise<string[]> {
  const finishers: string[] = [];
  for (let date = start; date <= end; date = addDays(date, 1)) {
    for (const f of await familyFinishes(groupId, date, userId)) {
      if (!finishers.includes(f.displayName)) finishers.push(f.displayName);
    }
  }
  const cheerers = await cheerNames(userId, start, end);
  return [
    ...(finishers.length > 0 ? [`${joinNames(finishers)} finished a goal this week.`] : []),
    ...(cheerers.length > 0 ? [`${joinNames(cheerers)} cheered you on this week.`] : []),
  ];
}

/**
 * The Sunday recap email: 18:00 on the member's own clock, the week Monday to Sunday ending on
 * their Sunday. Sent only when the group's `weekly_recap_enabled` and the member's recap email
 * switch are on, the member is not paused by the lapse journey and logged at least once that week
 * (a week of zero gets the welcome-back journey, not a tally). deliver() checks the switch again.
 *
 * Built up to four times in the 18:00 hour; the dedupe key `weekly_recap:<Sunday>` makes it send
 * once, and an already-sent Sunday is spotted before any of the heavier reads.
 */
export const weeklyRecap: Trigger = {
  name: 'weekly_recap',
  due: (user) => user.localHour === WEEKLY_RECAP_HOUR && utcDay(user.localDate).getUTCDay() === 0,
  build: async (user, now) => {
    if (user.remindersPausedAt) return [];

    const settings = await recapSettings(user.groupId, user.id);
    if (!settings || !settings.weeklyRecapEnabled || !settings.emailOn) return [];

    const dedupeKey = `weekly_recap:${user.localDate}`;
    if (await recapAlreadySent(user.id, dedupeKey)) return [];

    const end = user.localDate;
    const start = addDays(end, -6);
    const days = await loggedDays(user.id, start, end);
    if (days.length === 0) return [];

    const { streak } = await streakFacts(user.id, end);
    const goals = await goalFacts(user.id, appToday(now));
    const family = await familySentences(user.groupId, user.id, start, end);
    const bestDay = bestDayOf(days);
    const email = recapEmail({
      userId: user.id,
      name: user.displayName,
      weekLabel: weekLabel(start, end),
      daysLogged: days.length,
      streak,
      goals,
      ...(bestDay ? { bestDay } : {}),
      family,
      groupName: settings.groupName,
    });
    const message: Message = {
      kind: 'weekly_recap',
      channel: 'email',
      dedupeKey,
      sentFor: end,
      title: email.subject,
      body: `${days.length} of 7 days logged`,
      url: '/',
      email,
    };
    return [message];
  },
};
