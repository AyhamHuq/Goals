/**
 * The words of every notification: pure functions from facts to `{ title, body, url, tag?, actions? }`.
 * No database, no clock, no sending. A trigger gathers the facts (facts.ts), calls
 * `compose(kind, input)` and wraps the result in a Message for deliver().
 *
 * One voice, from the "Direct" copy of the redesign canvas:
 *  - name one goal, the exact amount, and what it changes ("Reading: 12 pages keeps you on pace");
 *  - permission, never guilt: no missed-day counts, nothing about who has not logged or set goals,
 *    never a comparison to family members; firm about the goal, never about the person;
 *  - numbers are whole when whole, one decimal otherwise, units agree with the number
 *    ("1 page", "12 pages").
 *
 * Email kinds (lapse_d7, lapse_d14, planning_email, weekly_recap) are composed by the email
 * templates, not here.
 *
 * Deep links: `/?log=<goalId>&amount=<n>` opens Today's log sheet for that goal, prefilled. Everything
 * else opens `/` (Today shows the New month and Welcome back screens by itself) or the Manage page.
 */
import { addDays, daysBetween, monthEnd, monthStart } from '../appClock';
import { fmtValue, niceAmount, roundUpAmount } from './pace';
import type { GoalFacts, Message, NotificationKind, PushAction } from './types';

/** What a composer returns: the content of one message. */
export type Composed = Pick<Message, 'title' | 'body' | 'url'> & { tag?: string; actions?: PushAction[] };

// ── Formatting ───────────────────────────────────────────────────────────────

/** Whole when whole, one decimal otherwise ("12", "2.5"); never "12.0". */
export function fmt(n: number): string {
  const rounded = Math.round(n * 10) / 10;
  return fmtValue(rounded === 0 ? 0 : rounded);
}

// Units that read the same in the singular and the plural (or are abbreviations)
const INVARIANT_UNITS = new Set([
  'juz', 'hizb', 'rakat', 'rakah', 'km', 'kg', 'lb', 'lbs', 'mi', 'min', 'mins', 'hr', 'hrs', 'oz', 'ml', 'cal', 'kcal',
  'reps', 'x', 'sq', 'g', 'm', 'l', 'cm', 'mm',
]);

/** The unit as it reads next to `n`: "1 page", "12 pages", "0.5 pages". */
export function unitFor(n: number, unit: string): string {
  const u = unit.trim();
  if (!/^[A-Za-z][A-Za-z -]*$/.test(u) || INVARIANT_UNITS.has(u.toLowerCase()) || u.length <= 2) return u;
  const lower = u.toLowerCase();
  const isPlural = lower.endsWith('s') && !lower.endsWith('ss');
  if (Math.abs(Math.round(n * 10) / 10) === 1) return isPlural ? u.slice(0, -1) : u;
  if (isPlural) return u;
  if (/(ch|sh|x|ss|z)$/i.test(u)) return `${u}es`;
  return `${u}s`;
}

/** "12 pages", "1 page", "0.4 lbs". */
export function amountText(n: number, unit: string): string {
  return `${fmt(n)} ${unitFor(n, unit)}`;
}

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** "December" for any date or period key starting YYYY-MM. */
export function monthName(dateOrPeriod: string): string {
  return MONTHS[Number(dateOrPeriod.slice(5, 7)) - 1];
}

const weekdayName = (date: string) => WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()];

const daysText = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

/** "Layla", "Layla and Adam", "Layla, Adam and Sam", "Layla, Adam and 2 others". */
export function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  if (names.length === 3) return `${names[0]}, ${names[1]} and ${names[2]}`;
  return `${names[0]}, ${names[1]} and ${names.length - 2} others`;
}

/** What a goal is called in a message: its category ("Reading"), else its title. */
export function goalLabel(goal: Pick<GoalFacts, 'title' | 'categoryName'>): string {
  return goal.categoryName?.trim() || goal.title;
}

/**
 * What a message calls the stretch of time a goal covers: its season, else its month when it is
 * exactly one, else nothing.
 */
function periodOf(goal: GoalFacts, localDate: string): string | null {
  return goal.seasonName ?? (goal.monthGoal === false ? null : monthName(localDate));
}

const logUrl = (goalId: string, amount?: number) =>
  amount && amount > 0 ? `/?log=${goalId}&amount=${fmt(amount)}` : `/?log=${goalId}`;

/** "Remind me at 9": hours on a 12-hour clock, no am/pm. */
const hourLabel = (hour: number) => String(hour % 12 || 12);

// ── Shared inputs ────────────────────────────────────────────────────────────

/** A suggested log: one goal and an amount (the smallest useful one for a lapse). */
export interface QuickLog {
  goalId: string;
  amount: number;
  unit: string;
}

/** A day's share: what the schedule plans for today, else what is left spread over the days left. */
const dayShare = (goal: GoalFacts): number | undefined => goal.plannedToday || goal.requiredPerDay;

/**
 * The amount worth suggesting for a goal today: what puts it back on pace, else a day's share.
 * null for measurement goals (a reading is a value, not an amount) and finished goals.
 */
export function quickLogFor(goal: GoalFacts): QuickLog | null {
  if (goal.goalType === 'measurement') return null;
  const amount = goal.neededToday > 0 ? goal.neededToday : roundUpAmount(dayShare(goal) ?? 0);
  return amount > 0 ? { goalId: goal.goalId, amount, unit: goal.unit } : null;
}

/** The smallest log that still counts: half a day's pace, for the "pick up where you left off" step. */
export function smallestLogFor(goal: GoalFacts): QuickLog | null {
  if (goal.goalType === 'measurement') return null;
  const perDay = dayShare(goal) ?? goal.neededToday;
  if (!(perDay > 0)) return null;
  return { goalId: goal.goalId, amount: niceAmount(perDay / 2), unit: goal.unit };
}

// ── Inputs per kind ──────────────────────────────────────────────────────────

export interface PaceCheckinInput {
  /** The goal that most needs attention (pickFocusGoal) */
  goal: GoalFacts;
  /** The member's local date, for the month's name */
  localDate: string;
  /** The member's local hour: "tonight" from 17:00, "today" before. Snooze is offered before 20:00. */
  localHour: number;
  /** Where "Remind me at ..." snoozes to; default 21 */
  snoozeHour?: number;
}

export interface StreakAtRiskInput {
  /** The streak that closes at midnight (any log keeps it) */
  streak: number;
  /** The quickest log to suggest; omit for none */
  quick?: (QuickLog & { label: string }) | null;
}

/** A turning point of a reading goal that has just been reached, and where it heads next. */
export interface TurnReached {
  /** 1 when readings were rising to it, -1 when falling */
  direction: 1 | -1;
  reading: number;
  nextReading: number;
  nextUntil: string;
}

export type MilestoneInput = { goal: GoalFacts } & (
  | { threshold: 50 | 80 | 100 }
  | { turn: TurnReached; localDate: string }
);

export interface FinishedEarlyInput {
  goal: GoalFacts;
  localDate: string;
  /** The stretch to offer, in the goal's unit; default: what the pace so far fits into the days left */
  stretchAmount?: number | null;
}

export interface FamilyFinishesInput {
  /** Display names of the members who finished a goal today, never the recipient */
  finishers: readonly string[];
  /** The recipient's own focus goal, named gently when they have one */
  ownGoal?: Pick<GoalFacts, 'title' | 'categoryName'> | null;
}

export interface Lapse3Input {
  localDate: string;
  /** The smallest useful log (smallestLogFor) */
  quick?: QuickLog | null;
}

export interface PlanningJoinedInput {
  localDate: string;
  /** Which nudge: 1 on the evening of day 1, 3 on day 3 */
  step?: 1 | 3;
  /** Members who have set goals this month, to say what the family picked; omit when none */
  peers?: readonly string[];
  /** What they picked, as category names ("reading", "running") */
  picked?: readonly string[];
}

export interface PlanningMonthEndInput {
  localDate: string;
  goalsOnTrack: number;
  goalsTotal: number;
}

export interface PlanningNoGoalsInput {
  localDate: string;
  /** Last month's goals */
  lastMonthGoals: readonly { label: string; target: number; unit: string; frequencyType?: 'total' | 'daily' | 'weekly' }[];
}

export interface LikeInput {
  likerName: string;
  goalTitle: string;
}

export interface NudgeInput {
  /** The admin who nudged; omit for "Your group admin" */
  adminName?: string | null;
}

export interface JoinRequestInput {
  requesterName: string;
  groupName: string;
}

export type GoalTypeProposalInput =
  | { what: 'type'; proposerName: string; typeName: string }
  | { what: 'unit'; proposerName: string; typeName: string; unitName: string };

export type GoalTypeDecisionInput =
  | { what: 'type'; approved: boolean; typeName: string; note?: string | null }
  | { what: 'unit'; approved: boolean; typeName: string; unitName: string; note?: string | null };

export interface ChallengeStartedInput {
  durationDays: number;
  giftCardName?: string | null;
  giftCardAmount?: string | number | null;
}

export type ChallengeWinnerInput =
  | { audience: 'winner' }
  | { audience: 'admin'; adminName?: string | null; winnerName: string };

export type NoInput = Record<string, never>;

/** The one typed input of each composable kind. */
export interface ComposerInputs {
  pace_checkin: PaceCheckinInput;
  streak_at_risk: StreakAtRiskInput;
  milestone: MilestoneInput;
  finished_early: FinishedEarlyInput;
  family_finishes: FamilyFinishesInput;
  lapse_d3: Lapse3Input;
  planning_joined: PlanningJoinedInput;
  planning_month_end: PlanningMonthEndInput;
  planning_no_goals: PlanningNoGoalsInput;
  like: LikeInput;
  nudge: NudgeInput;
  join_request: JoinRequestInput;
  goal_type_proposal: GoalTypeProposalInput;
  goal_type_decision: GoalTypeDecisionInput;
  challenge_started: ChallengeStartedInput;
  challenge_winner: ChallengeWinnerInput;
  challenge_judging: NoInput;
  test: NoInput;
}

export type ComposableKind = keyof ComposerInputs;
// Compile-time check: every composable kind is a NotificationKind
const _kinds: ComposableKind extends NotificationKind ? true : never = true;
void _kinds;

// ── Scheduled kinds ──────────────────────────────────────────────────────────

export function paceCheckin(input: PaceCheckinInput): Composed {
  const { goal, localDate, localHour } = input;
  const label = goalLabel(goal);
  const period = periodOf(goal, localDate);
  const forPeriod = period ? ` for ${period}` : '';
  const when = localHour >= 17 ? 'tonight' : 'today';
  const snoozeHour = input.snoozeHour ?? 21;
  const snooze: PushAction[] =
    localHour < 20 && snoozeHour > localHour ? [{ action: 'snooze', title: `Remind me at ${hourLabel(snoozeHour)}` }] : [];
  const delta = goal.paceDelta;

  // A measurement goal is a reading, not an amount to add
  if (goal.goalType === 'measurement') {
    const off = delta === null ? 0 : Math.abs(delta);
    return {
      title: off > 0 ? `${label}: ${amountText(off, goal.unit)} off pace` : `${label}: a reading keeps you on pace`,
      body: `Log ${when === 'tonight' ? "tonight's" : "today's"} reading and you'll see where you stand${forPeriod}.`,
      url: logUrl(goal.goalId),
      tag: 'pace',
      actions: [{ action: 'log', title: 'Log a reading' }, ...snooze],
    };
  }

  if (goal.neededToday > 0) {
    const needed = goal.neededToday;
    const logAction: PushAction = { action: 'log', title: `Log ${amountText(needed, goal.unit)}` };
    let body: string;
    if (goal.frequencyType === 'daily') {
      // For a daily goal the gap includes today's own target; only the rest is "behind"
      const behind = needed - goal.target;
      body =
        behind > 0.05
          ? `You're ${amountText(behind, goal.unit)} behind${forPeriod}. ${capitalise(when)}'s ${fmt(needed)} squares it.`
          : `${capitalise(when)}'s ${amountText(needed, goal.unit)} keeps ${period ?? 'you'} on track.`;
    } else {
      const behind = delta === null ? needed : -delta;
      body =
        fmt(behind) === fmt(needed)
          ? `You're ${amountText(behind, goal.unit)} behind${forPeriod}. Logging ${fmt(needed)} ${when} puts you back on pace.`
          : `You're ${amountText(behind, goal.unit)} behind${forPeriod}, and ${when === 'tonight' ? "tonight's" : "today's"} ${fmt(needed)} squares it.`;
    }
    return {
      title: `${label}: ${amountText(needed, goal.unit)} keeps you on pace`,
      body,
      url: logUrl(goal.goalId, needed),
      tag: 'pace',
      actions: [logAction, ...snooze],
    };
  }

  // On pace or ahead: a day's share keeps it that way
  const perDay = roundUpAmount(dayShare(goal) ?? 0);
  if (perDay <= 0) {
    return { title: `${label} is done${forPeriod}`, body: 'Nicely done.', url: '/', tag: 'pace' };
  }
  const ahead = delta !== null && delta > 0 ? delta : 0;
  return {
    title: `${label}: ${amountText(perDay, goal.unit)} keeps you on pace`,
    body: ahead > 0 ? `You're ${amountText(ahead, goal.unit)} ahead${forPeriod}. Keep it going?` : `You're right on pace${forPeriod}.`,
    url: logUrl(goal.goalId, perDay),
    tag: 'pace',
    actions: [{ action: 'log', title: `Log ${amountText(perDay, goal.unit)}` }, ...snooze],
  };
}

export function streakAtRisk(input: StreakAtRiskInput): Composed {
  const { streak, quick } = input;
  const title = streak >= 2 ? `Your ${streak}-day streak closes at midnight` : 'Your streak closes at midnight';
  const base = 'One log of anything keeps it.';
  if (!quick || !(quick.amount > 0)) return { title, body: base, url: '/', tag: 'streak' };
  return {
    title,
    body: `${base} ${quick.label} is the quickest: ${amountText(quick.amount, quick.unit)} to go today.`,
    url: logUrl(quick.goalId, quick.amount),
    tag: 'streak',
    actions: [{ action: 'log', title: `Log ${amountText(quick.amount, quick.unit)}` }],
  };
}

export function lapseD3(input: Lapse3Input): Composed {
  const month = monthName(input.localDate);
  const { quick } = input;
  return {
    title: 'Pick up where you left off',
    body: `No catching up needed. Log one thing and we'll redo the plan for the rest of ${month}.`,
    url: quick ? logUrl(quick.goalId, quick.amount) : '/',
    tag: 'welcome_back',
    ...(quick ? { actions: [{ action: 'log' as const, title: `Log ${amountText(quick.amount, quick.unit)}` }] } : {}),
  };
}

export function planningJoined(input: PlanningJoinedInput): Composed {
  const month = monthName(input.localDate);
  const picked = input.picked && input.picked.length > 0 ? joinNames(input.picked) : '';
  const peers = input.peers && input.peers.length > 0 ? joinNames(input.peers) : '';
  if (input.step === 3) {
    return {
      title: `Ready to set ${month}'s goals?`,
      body: 'It takes under a minute, and you can change them any time.',
      url: '/',
    };
  }
  return {
    title: `What do you want to do in ${month}?`,
    body: peers && picked ? `${peers} picked ${picked}. Set your first goal in under a minute.` : 'Set your first goal in under a minute.',
    url: '/',
  };
}

export function planningMonthEnd(input: PlanningMonthEndInput): Composed {
  const { localDate, goalsOnTrack, goalsTotal } = input;
  const month = monthName(localDate);
  const next = monthName(addDays(monthEnd(localDate), 1));
  const left = daysBetween(localDate, monthEnd(localDate));
  const ends = left <= 0 ? 'today' : left === 1 ? 'tomorrow' : weekdayName(monthEnd(localDate));
  const status =
    goalsTotal <= 0 || goalsOnTrack <= 0
      ? ''
      : goalsOnTrack >= goalsTotal
        ? goalsTotal === 1
          ? 'Your goal is on track. '
          : `All ${goalsTotal} goals are on track. `
        : `You're on track for ${goalsOnTrack} of ${goalsTotal} goals. `;
  return {
    title: `${month} wraps up ${ends}`,
    body: `${status}Plan ${next} when you're ready: last month's goals carry over in one tap.`,
    url: '/',
  };
}

export function planningNoGoals(input: PlanningNoGoalsInput): Composed {
  const month = monthName(input.localDate);
  const last = monthName(monthStart(input.localDate, 1));
  const goals = input.lastMonthGoals.map(describeGoal);
  const shown = goals.slice(0, 3).join(', ');
  const more = goals.length > 3 ? ` and ${goals.length - 3} more` : '';
  return {
    title: `${month} has no goals yet`,
    body: goals.length > 0 ? `Same as ${last}? ${shown}${more}. Tap to keep them.` : 'Set your first goal in under a minute.',
    url: '/',
  };
}

function describeGoal(g: PlanningNoGoalsInput['lastMonthGoals'][number]): string {
  const base = `${g.label} ${amountText(g.target, g.unit)}`;
  return g.frequencyType === 'daily' ? `${base} a day` : g.frequencyType === 'weekly' ? `${base} a week` : base;
}

export function familyFinishes(input: FamilyFinishesInput): Composed {
  // Only ever who finished: never a count of who has not, never a comparison
  const names = joinNames(input.finishers);
  return {
    title: `${names} finished today`,
    body: input.ownGoal ? `Your ${goalLabel(input.ownGoal)} goal is up next, whenever you're ready.` : 'A good day for the family.',
    url: '/',
    tag: 'family',
  };
}

// ── Event kinds ──────────────────────────────────────────────────────────────

/** "Down to 150. Next: up to 160 by Jul 31." The year is added when it is not this one. */
function turnReached(goal: GoalFacts, turn: TurnReached, localDate: string): Composed {
  const { direction, reading, nextReading, nextUntil } = turn;
  const year = nextUntil.slice(0, 4) === localDate.slice(0, 4) ? '' : `, ${nextUntil.slice(0, 4)}`;
  const by = `${monthName(nextUntil).slice(0, 3)} ${Number(nextUntil.slice(8, 10))}${year}`;
  const next = nextReading > reading ? 'up' : 'down';
  return {
    title: `${goalLabel(goal)}: you reached ${amountText(reading, goal.unit)}`,
    body: `${direction > 0 ? 'Up' : 'Down'} to ${fmt(reading)}. Next: ${next} to ${fmt(nextReading)} by ${by}.`,
    url: '/',
  };
}

export function milestone(input: MilestoneInput): Composed {
  if ('turn' in input) return turnReached(input.goal, input.turn, input.localDate);
  const { goal, threshold } = input;
  const label = goalLabel(goal);
  const days = goal.daysLeft;
  const url = '/';

  if (goal.goalType === 'measurement') {
    const left = Math.abs(goal.target - goal.done);
    if (threshold === 100) {
      return { title: `${label}: you reached ${amountText(goal.target, goal.unit)}`, body: 'Nicely done.', url };
    }
    return {
      title: `${label}: ${threshold}% of the way to ${amountText(goal.target, goal.unit)}`,
      body: days > 0 ? `${amountText(left, goal.unit)} to go with ${daysText(days)} left.` : `${amountText(left, goal.unit)} to go, and today is the last day.`,
      url,
    };
  }

  const target = goal.total ?? goal.target;
  const left = Math.max(target - goal.done, 0);
  if (threshold === 100) {
    return {
      title: `${fmt(goal.done)} of ${amountText(target, goal.unit)}. ${label} is done`,
      body: days > 0 ? `Done with ${daysText(days)} to spare. Nicely done.` : 'Done on the last day. Nicely done.',
      url,
    };
  }
  const pace = days > 0 ? ` That is ${fmt(left / days)} a day.` : '';
  return {
    title:
      threshold === 50
        ? `Halfway on ${label}: ${fmt(goal.done)} of ${amountText(target, goal.unit)}`
        : `${fmt(goal.done)} of ${amountText(target, goal.unit)}. ${label}, nicely done`,
    body:
      days > 0
        ? `${amountText(left, goal.unit)} left with ${daysText(days)} to go.${pace}`
        : `${amountText(left, goal.unit)} left, and today is the last day.`,
    url,
  };
}

export function finishedEarly(input: FinishedEarlyInput): Composed {
  const { goal, localDate } = input;
  const label = goalLabel(goal);
  const period = periodOf(goal, localDate);
  const forRest = period ? ` for the rest of ${period}` : '';
  const days = goal.daysLeft;
  if (days <= 0) return { title: `${label} is done`, body: 'Nicely done.', url: '/' };

  const title = `${label} done with ${daysText(days)} to spare`;
  const actions: PushAction[] = [{ action: 'open', title: 'Add a stretch goal' }];
  if (goal.goalType === 'measurement') {
    return { title, body: `Nicely done. Want a new target${forRest}?`, url: '/', actions };
  }
  const elapsed = goal.daysElapsed ?? Number(localDate.slice(8, 10));
  const stretch =
    input.stretchAmount !== undefined ? input.stretchAmount : niceAmount((goal.done / Math.max(elapsed, 1)) * days);
  if (!stretch || stretch <= 0) {
    return { title, body: `Nicely done. Want a stretch goal${forRest}?`, url: '/', actions };
  }
  return {
    title,
    body: `Nicely done. Want a stretch goal${forRest}? ${fmt(stretch)} more ${unitFor(stretch, goal.unit)} fits your pace.`,
    url: '/',
    actions,
  };
}

export function like(input: LikeInput): Composed {
  return {
    title: `${input.likerName} liked your progress`,
    body: `Your ${input.goalTitle} is getting noticed. Keep it going.`,
    url: '/',
  };
}

export function nudge(input: NudgeInput): Composed {
  return {
    title: `${input.adminName?.trim() || 'Your group admin'} is cheering you on`,
    body: 'One small log today is plenty.',
    url: '/',
  };
}

export function joinRequest(input: JoinRequestInput): Composed {
  return {
    title: 'New join request',
    body: `${input.requesterName} would like to join ${input.groupName}.`,
    url: '/members',
  };
}

export function goalTypeProposal(input: GoalTypeProposalInput): Composed {
  if (input.what === 'unit') {
    return {
      title: 'New unit request',
      body: `${input.proposerName} wants to track ${input.typeName} in ${input.unitName}.`,
      url: '/members/types',
    };
  }
  return { title: 'New goal type request', body: `${input.proposerName} suggested ${input.typeName}.`, url: '/members/types' };
}

export function goalTypeDecision(input: GoalTypeDecisionInput): Composed {
  const noun = input.what === 'unit' ? 'Unit' : 'Goal type';
  const name = input.what === 'unit' ? input.unitName : input.typeName;
  const where = input.what === 'unit' ? ` on ${input.typeName}` : '';
  const note = input.note?.trim();
  if (input.approved) {
    return {
      title: `${noun} approved`,
      body: input.what === 'unit' ? `${name} was approved${where}. You can log in it now.` : `${name} was approved. You can set a goal with it now.`,
      url: '/',
    };
  }
  return {
    title: `${noun} not approved`,
    body: note ? `${name} wasn't approved${where}: ${note}` : `${name} wasn't approved${where}.`,
    url: '/',
  };
}

export function challengeStarted(input: ChallengeStartedInput): Composed {
  const card = input.giftCardName ? `a ${input.giftCardAmount ? `$${input.giftCardAmount} ` : ''}${input.giftCardName} gift card` : 'a gift card';
  return {
    title: 'Gift card challenge started',
    body: `Log every day for the next ${daysText(input.durationDays)} for a chance to win ${card}.`,
    url: '/',
  };
}

export function challengeWinner(input: ChallengeWinnerInput): Composed {
  if (input.audience === 'winner') {
    return { title: 'You won the gift card challenge', body: "Your gift card is on its way.", url: '/' };
  }
  return {
    title: 'Challenge winner picked',
    body: `${input.adminName?.trim() || 'An admin'} picked ${input.winnerName} as the winner. Don't forget to send the gift card.`,
    url: '/members/challenges',
  };
}

export function challengeJudging(): Composed {
  return {
    title: 'The gift card challenge has ended',
    body: 'Review the standings and pick a winner.',
    url: '/members/challenges',
  };
}

export function testNotification(): Composed {
  return {
    title: 'Notifications are on',
    body: "This is a test. When a check-in is useful, it will look like this.",
    url: '/',
  };
}

function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// ── Entry point ──────────────────────────────────────────────────────────────

/** The content of a notification of `kind`, from that kind's typed input. */
export function compose<K extends ComposableKind>(kind: K, input: ComposerInputs[K]): Composed {
  switch (kind) {
    case 'pace_checkin': return paceCheckin(input as PaceCheckinInput);
    case 'streak_at_risk': return streakAtRisk(input as StreakAtRiskInput);
    case 'milestone': return milestone(input as MilestoneInput);
    case 'finished_early': return finishedEarly(input as FinishedEarlyInput);
    case 'family_finishes': return familyFinishes(input as FamilyFinishesInput);
    case 'lapse_d3': return lapseD3(input as Lapse3Input);
    case 'planning_joined': return planningJoined(input as PlanningJoinedInput);
    case 'planning_month_end': return planningMonthEnd(input as PlanningMonthEndInput);
    case 'planning_no_goals': return planningNoGoals(input as PlanningNoGoalsInput);
    case 'like': return like(input as LikeInput);
    case 'nudge': return nudge(input as NudgeInput);
    case 'join_request': return joinRequest(input as JoinRequestInput);
    case 'goal_type_proposal': return goalTypeProposal(input as GoalTypeProposalInput);
    case 'goal_type_decision': return goalTypeDecision(input as GoalTypeDecisionInput);
    case 'challenge_started': return challengeStarted(input as ChallengeStartedInput);
    case 'challenge_winner': return challengeWinner(input as ChallengeWinnerInput);
    case 'challenge_judging': return challengeJudging();
    case 'test': return testNotification();
    default: throw new Error(`No composer for kind "${String(kind)}"`);
  }
}
