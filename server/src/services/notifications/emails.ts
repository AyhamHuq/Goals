/**
 * The notification emails: the Sunday recap, the lapse journey's day 7 and 14, and the planning
 * journey's day 7. Each returns `EmailContent` for a Message with channel 'email'.
 *
 * Stub (Wave 2J replaces the bodies with the designed layout, links each email's footer to a
 * working unsubscribe, and sends the List-Unsubscribe headers). The input shapes are the contract
 * the trigger PRs build against: change them only additively.
 */
import { appOrigin } from '../manageService';
import type { Category, EmailContent, GoalFacts } from './types';

export interface RecapEmailInput {
  userId: string;
  name: string;
  /** e.g. "Nov 9 – 15" */
  weekLabel: string;
  daysLogged: number;
  streak: number;
  goals: GoalFacts[];
  /** e.g. "Thursday", with one sentence about it */
  bestDay?: { day: string; note: string };
  /** Plain sentences about the group's week: finishes, cheers. Never who hasn't logged. */
  family: string[];
  groupName: string;
}

export interface LapseEmailInput {
  userId: string;
  step: 'd7' | 'd14';
  name: string;
  goals: GoalFacts[];
  /** The smallest useful log for the button, e.g. "5 pages" */
  smallStep?: string;
}

export interface PlanningEmailInput {
  userId: string;
  name: string;
  /** e.g. "December" */
  monthLabel: string;
  lastMonth: { done: number; total: number; label: string };
  suggestions: { title: string; target: number; unit: string }[];
}

/** The link in an email's footer that turns that category's email off. Stub: My notifications. */
export function unsubscribeUrl(_userId: string, _category: Category): string {
  return `${appOrigin()}/?notifications=1`;
}

function plain(subject: string, lines: string[], cta: string, userId: string, category: Category): EmailContent {
  const unsubscribe = unsubscribeUrl(userId, category);
  const text = [...lines, '', `${cta}: ${appOrigin()}/`, '', `Change what you get: ${unsubscribe}`].join('\n');
  const html = `<p>${lines.join('</p><p>')}</p><p><a href="${appOrigin()}/">${cta}</a></p><p><a href="${unsubscribe}">Change what you get</a></p>`;
  return { subject, html, text };
}

export function recapEmail(input: RecapEmailInput): EmailContent {
  return plain(
    `Your week: ${input.daysLogged} of 7 days logged`,
    [`Your week, ${input.name} · ${input.weekLabel}`, ...input.family],
    'Plan this week in Goals',
    input.userId,
    'recap',
  );
}

export function lapseEmail(input: LapseEmailInput): EmailContent {
  return input.step === 'd7'
    ? plain(`Your goals are still here, ${input.name}`, ['Pick up where you left off.'], 'Start again', input.userId, 'welcome_back')
    : plain("We'll go quiet for now", ['Your goals and history are saved.'], 'Open Goals', input.userId, 'welcome_back');
}

export function planningEmail(input: PlanningEmailInput): EmailContent {
  return plain(
    `Your ${input.monthLabel}, ready to go`,
    [`${input.lastMonth.label}: ${input.lastMonth.done} of ${input.lastMonth.total} done.`],
    `Plan ${input.monthLabel}`,
    input.userId,
    'planning',
  );
}
