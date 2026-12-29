/**
 * The shared shapes of the notification pipeline:
 *
 *   trigger (planner or event hook) → facts → composer → Message → deliver() → push / email
 *
 * Kept free of runtime code so every part of the pipeline can import it.
 */
import type { FrequencyType, GoalType } from '../../types';

/** What a member can turn on or off per channel in My notifications, plus group events (always on). */
export type Category =
  | 'pace'
  | 'streak'
  | 'milestone'
  | 'family'
  | 'planning'
  | 'recap'
  | 'welcome_back'
  | 'group';

export type Channel = 'push' | 'email';

export interface ChannelSwitch {
  push: boolean;
  email: boolean;
}

/** A member's overrides (`users.notification_channels`), layered over DEFAULT_CHANNELS. */
export type ChannelOverrides = Partial<Record<Category, Partial<ChannelSwitch>>>;

/** Every message the app sends. Stored in `notification_log.notification_type` (VARCHAR 32). */
export type NotificationKind =
  // Scheduled (planner triggers)
  | 'pace_checkin'
  | 'streak_at_risk'
  | 'lapse_d3'
  | 'lapse_d7'
  | 'lapse_d14'
  | 'planning_joined'
  | 'planning_month_end'
  | 'planning_no_goals'
  | 'planning_email'
  | 'family_finishes'
  | 'weekly_recap'
  // Event-driven
  | 'milestone'
  | 'finished_early'
  | 'like'
  | 'nudge'
  | 'join_request'
  | 'goal_type_proposal'
  | 'goal_type_decision'
  | 'challenge_started'
  | 'challenge_winner'
  | 'challenge_judging'
  | 'test'
  // Rows written before migration 017
  | 'reminder_daily'
  | 'reminder_closeout';

/** A button on a push notification. The service worker handles each `action`. */
export interface PushAction {
  /** log: open the log sheet prefilled · snooze: POST /api/notifications/:nid/snooze · open: open `url` */
  action: 'log' | 'snooze' | 'open';
  title: string;
}

/** The JSON a push carries to the service worker (client/public/sw.js). */
export interface PushPayload {
  title: string;
  body: string;
  /** Same-origin path to open on tap, e.g. `/?log=<goalId>&amount=12` */
  url: string;
  /** Replaces an earlier notification with the same tag on the device */
  tag?: string;
  /** notification_log.id, for POST /api/notifications/:nid/opened and /snooze */
  nid?: string;
  actions?: PushAction[];
}

export interface EmailContent {
  subject: string;
  html: string;
  text: string;
  /** The one-click unsubscribe link, sent as List-Unsubscribe headers (sendEmail takes this field as is) */
  listUnsubscribeUrl?: string;
}

/** One message for one member, ready for deliver(). */
export interface Message {
  kind: NotificationKind;
  /** Usually KIND_CATEGORY[kind]; set explicitly only to override it */
  category?: Category;
  channel: Channel;
  /**
   * Unique per member: deliver() sends a key at most once (notification_log UNIQUE(user_id, dedupe_key)).
   * Convention: `<kind>:<local date>` for once a day, `milestone:<goalId>:<50|80|100>` or
   * `milestone:<goalId>:turn:<n>`,
   * `lapse:<first quiet day>:d7`.
   */
  dedupeKey: string;
  /** The member's local date the message is for (notification_log.sent_for) */
  sentFor: string;
  title: string;
  body: string;
  url: string;
  tag?: string;
  actions?: PushAction[];
  goalId?: string | null;
  /** Who caused it (an admin's nudge), for notification_log.sent_by */
  sentBy?: string | null;
  /** Required when channel is 'email' */
  email?: EmailContent;
}

export type DeliveryOutcome =
  | 'sent'
  | 'queued' // quiet hours or snooze: sent later by the queue flush
  | 'skipped_pref' // the member turned this category/channel off, or reminders are paused
  | 'skipped_cap' // over the member's daily limit
  | 'duplicate' // dedupe key already used
  | 'no_target' // no push subscription, or no email address
  | 'failed';

export interface DeliveryResult {
  outcome: DeliveryOutcome;
  /** notification_log.id when a row was written */
  nid?: string;
}

/** One goal's standing, as the composer needs it (built by facts.ts). */
export interface GoalFacts {
  goalId: string;
  title: string;
  unit: string;
  frequencyType: FrequencyType;
  goalType: GoalType;
  target: number;
  /** The whole target: a daily or weekly goal's amounts added up; unset for a reading goal */
  total?: number;
  /** True when the goal's schedule makes this a rest day for the member */
  restDay?: boolean;
  /** What a scheduled goal plans for the day itself; 0 on a rest day, unset without a schedule */
  plannedToday?: number;
  /** Progress so far, in the goal's unit */
  done: number;
  percentage: number;
  /** Positive = ahead of pace, negative = behind, in the goal's unit; null when there is no pace */
  paceDelta: number | null;
  /** The amount that puts the goal back on pace today (0 when on pace or ahead) */
  neededToday: number;
  /** Days left in the goal after today */
  daysLeft: number;
  /** Which day of the goal today is (1 on its first); default: the day of the month */
  daysElapsed?: number;
  /** False for a goal whose dates are not exactly one calendar month, so no message names a month */
  monthGoal?: boolean;
  /** The season the goal runs over, which messages name instead of a month */
  seasonName?: string | null;
  /** The category's name ("Reading"), which notifications call the goal; falls back to `title` */
  categoryName?: string | null;
  /** Per remaining day (today included) to finish on time; 0 once the goal is done */
  requiredPerDay?: number;
  /**
   * How far behind pace, in points of the goal's target (0 when on pace or ahead). Comparable
   * across goal types, so pickFocusGoal can rank them.
   */
  paceGapPct?: number;
}

/** A member as the planner sees them on one run, with their local clock already worked out. */
export interface PlannerUser {
  id: string;
  groupId: string;
  displayName: string;
  /** IANA name; users.timezone or APP_TIMEZONE */
  timezone: string;
  /** YYYY-MM-DD on the member's clock */
  localDate: string;
  /** 0-23 on the member's clock */
  localHour: number;
  smartTiming: boolean;
  usualLogHour: number | null;
  reminderHour: number;
  pushRemindersEnabled: boolean;
  remindersPausedAt: Date | null;
  createdAt: Date;
}

/**
 * A scheduled trigger. The planner runs every 15 minutes, works out each member's local clock and
 * calls `build` for every trigger whose `due` says yes. deliver()'s dedupe keys make a trigger that
 * is due on several runs in the same hour send once.
 */
export interface Trigger {
  name: string;
  due(user: PlannerUser, now: Date): boolean;
  build(user: PlannerUser, now: Date): Promise<Message[]>;
}
