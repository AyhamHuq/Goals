import { appToday, daysBetween, monthEnd, monthStart } from '../../appClock';
import { compose } from '../composer';
import { planningEmail } from '../emails';
import { goalFacts } from '../facts';
import type { GoalFacts, Message, PlannerUser, Trigger } from '../types';
import { countGoalsInPeriod, monthLabel } from './journeyQueries';

/**
 * The not-setting-goals journey, in the "planning" category. Dates (the month, its end, "the 3rd")
 * are on the group's clock, like the goals' dates; the hour is the member's own.
 *
 * Pushes go out at 19:00 member-local (`PUSH_HOUR`), the email at 10:00 (`EMAIL_HOUR`). Each step
 * has a window of days rather than one day, so a member whose evening was missed (server down, a
 * push held back by the daily limit) is tried again on the next day; the dedupe key makes it once
 * per month.
 *
 *   step            when                                      who                                          key (`planning:<YYYY-MM>:...`)
 *   planning_joined 1-2 days after joining: step 1;           no goals this month                           joined1 / joined3
 *                   3-6 days after: step 3
 *   month_end       1-3 days before the month ends            has goals this month                          month_end
 *   no_goals        the 3rd to the 6th                        no goals this month, goals last month         no_goals
 *   planning_email  the 7th to the 9th (10:00)                no goals this month, goals last month         email
 *
 * "Days after joining" counts member-local dates from `users.created_at`. A goal waiting for the
 * admin's approval counts as set; an archived or rejected one doesn't, and a longer goal running
 * this month does. The month-end message and "last month's goals" are about one-month goals only:
 * those are what end with the month and carry over. The email needs last
 * month's goals to say anything ("November: 3 of 4 done"), so a member who never set any gets the
 * joined steps only. When the joined step and `no_goals` are both due on one evening (a member who
 * joined in the last days of last month), only the joined step goes out.
 *
 * A member whose reminders are paused (the lapse journey reached day 14) gets none of this.
 */

export const PUSH_HOUR = 19;
export const EMAIL_HOUR = 10;

/** Last month's goals as the composer and the email name them: the category, else the title. */
const labelOf = (g: GoalFacts) => g.categoryName?.trim() || g.title;

const periodOf = (date: string) => date.slice(0, 7);

/** True from the `from`th to the `to`th day of the month `date` is in. */
const inWindow = (date: string, from: number, to: number) => {
  const day = Number(date.slice(8, 10));
  return day >= from && day <= to;
};

async function joinedStep(user: PlannerUser, today: string, hasGoals: () => Promise<boolean>): Promise<Message | null> {
  const joinedOn = appToday(user.createdAt, user.timezone);
  const age = daysBetween(joinedOn, user.localDate);
  const step = age >= 1 && age <= 2 ? 1 : age >= 3 && age <= 6 ? 3 : null;
  if (step === null || (await hasGoals())) return null;
  return {
    kind: 'planning_joined',
    channel: 'push',
    dedupeKey: `planning:${periodOf(today)}:joined${step}`,
    sentFor: user.localDate,
    ...compose('planning_joined', { localDate: today, step }),
  };
}

async function monthEndStep(user: PlannerUser, today: string): Promise<Message | null> {
  const left = daysBetween(today, monthEnd(today));
  if (left < 1 || left > 3) return null;
  const goals = await goalFacts(user.id, today, { oneMonthOnly: true });
  if (goals.length === 0) return null;
  const onTrack = goals.filter((g) => g.percentage >= 100 || (g.paceDelta !== null && g.paceDelta >= 0)).length;
  return {
    kind: 'planning_month_end',
    channel: 'push',
    dedupeKey: `planning:${periodOf(today)}:month_end`,
    sentFor: user.localDate,
    ...compose('planning_month_end', { localDate: today, goalsOnTrack: onTrack, goalsTotal: goals.length }),
  };
}

/** What last month's goals looked like at the end of last month (active, unarchived goals). */
const lastMonthFacts = (userId: string, today: string) =>
  goalFacts(userId, monthEnd(monthStart(today, 1)), { oneMonthOnly: true });

async function noGoalsStep(user: PlannerUser, today: string): Promise<Message | null> {
  if (!inWindow(today, 3, 6)) return null;
  const last = await lastMonthFacts(user.id, today);
  if (last.length === 0) return null;
  return {
    kind: 'planning_no_goals',
    channel: 'push',
    dedupeKey: `planning:${periodOf(today)}:no_goals`,
    sentFor: user.localDate,
    ...compose('planning_no_goals', {
      localDate: today,
      lastMonthGoals: last.map((g) => ({
        label: labelOf(g),
        target: g.target,
        unit: g.unit,
        frequencyType: g.frequencyType,
      })),
    }),
  };
}

async function emailStep(user: PlannerUser, today: string): Promise<Message | null> {
  const last = await lastMonthFacts(user.id, today);
  if (last.length === 0) return null;
  const email = planningEmail({
    userId: user.id,
    name: user.displayName,
    monthLabel: monthLabel(today),
    lastMonth: {
      done: last.filter((g) => g.percentage >= 100).length,
      total: last.length,
      label: monthLabel(monthStart(today, 1)),
    },
    suggestions: last.map((g) => ({ title: labelOf(g), target: g.target, unit: g.unit })),
  });
  return {
    kind: 'planning_email',
    channel: 'email',
    dedupeKey: `planning:${periodOf(today)}:email`,
    sentFor: user.localDate,
    title: email.subject,
    body: email.text.split('\n')[0],
    url: '/',
    email,
  };
}

export const planningJourney: Trigger = {
  name: 'planning_journey',

  due: (user) => !user.remindersPausedAt && (user.localHour === PUSH_HOUR || user.localHour === EMAIL_HOUR),

  async build(user, now): Promise<Message[]> {
    const today = appToday(now);

    // One count at most, shared by the steps that ask "has this member set goals this month?"
    let goalCount: number | undefined;
    const hasGoals = async () => (goalCount ??= await countGoalsInPeriod(user.id, periodOf(today))) > 0;

    if (user.localHour === EMAIL_HOUR) {
      if (!inWindow(today, 7, 9) || (await hasGoals())) return [];
      const email = await emailStep(user, today);
      return email ? [email] : [];
    }

    if (user.localHour !== PUSH_HOUR) return [];

    const joined = await joinedStep(user, today, hasGoals);
    if (joined) return [joined];

    // Goals this month (month end) and no goals this month (the 3rd) can't both hold, so at most one
    const monthEndMessage = await monthEndStep(user, today);
    if (monthEndMessage) return [monthEndMessage];

    if (await hasGoals()) return [];
    const noGoals = await noGoalsStep(user, today);
    return noGoals ? [noGoals] : [];
  },
};
