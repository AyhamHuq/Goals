import type { Category, Channel, ChannelOverrides, ChannelSwitch, NotificationKind } from './types';

export const CATEGORIES: readonly Category[] = [
  'pace',
  'streak',
  'milestone',
  'family',
  'planning',
  'recap',
  'welcome_back',
  'group',
];

/** The rows of My notifications. Group events (join requests, approvals, challenges) are always on. */
export const USER_CATEGORIES: readonly Category[] = CATEGORIES.filter((c) => c !== 'group');

/** Where each category goes when the member hasn't changed it (the My notifications design). */
export const DEFAULT_CHANNELS: Readonly<Record<Category, ChannelSwitch>> = {
  pace: { push: true, email: false },
  streak: { push: true, email: false },
  milestone: { push: true, email: false },
  family: { push: true, email: false },
  planning: { push: true, email: true },
  recap: { push: false, email: true },
  welcome_back: { push: true, email: true },
  group: { push: true, email: false },
};

export const KIND_CATEGORY: Readonly<Record<NotificationKind, Category>> = {
  pace_checkin: 'pace',
  reminder_daily: 'pace',
  streak_at_risk: 'streak',
  reminder_closeout: 'streak',
  milestone: 'milestone',
  finished_early: 'planning',
  like: 'family',
  nudge: 'family',
  family_finishes: 'family',
  planning_joined: 'planning',
  planning_month_end: 'planning',
  planning_no_goals: 'planning',
  planning_email: 'planning',
  weekly_recap: 'recap',
  lapse_d3: 'welcome_back',
  lapse_d7: 'welcome_back',
  lapse_d14: 'welcome_back',
  join_request: 'group',
  goal_type_proposal: 'group',
  goal_type_decision: 'group',
  challenge_started: 'group',
  challenge_winner: 'group',
  challenge_judging: 'group',
  test: 'group',
};

export function categoryOf(kind: NotificationKind): Category {
  return KIND_CATEGORY[kind];
}

/** Pushes count toward the member's daily limit (likes and nudges too); group events and email don't. */
export function countsTowardCap(category: Category, channel: Channel): boolean {
  return channel === 'push' && category !== 'group';
}

/** The member's channels: their overrides over the defaults. Group events can't be turned off. */
export function effectiveChannels(overrides: ChannelOverrides): Record<Category, ChannelSwitch> {
  const result = {} as Record<Category, ChannelSwitch>;
  for (const category of CATEGORIES) {
    const own = category === 'group' ? undefined : overrides[category];
    result[category] = { ...DEFAULT_CHANNELS[category], ...own };
  }
  return result;
}

/** Reads `users.notification_channels` (or a request body) down to known categories and boolean channels. */
export function parseChannelOverrides(raw: unknown): ChannelOverrides {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: ChannelOverrides = {};
  for (const category of USER_CATEGORIES) {
    const value = (raw as Record<string, unknown>)[category];
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
    const entry: Partial<ChannelSwitch> = {};
    for (const channel of ['push', 'email'] as const) {
      const flag = (value as Record<string, unknown>)[channel];
      if (typeof flag === 'boolean') entry[channel] = flag;
    }
    if (Object.keys(entry).length > 0) result[category] = entry;
  }
  return result;
}
