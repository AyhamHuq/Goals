import type { RecentPace } from '../api/goals';
import type {
  ActiveChallengeInfo,
  BigGoal,
  Category,
  GoalWithProgress,
  GroupDashboardResponse,
  PersonalDashboardResponse,
  ProgressEntry,
  SeasonSummary,
} from '../types';
import { goalMonths, localToday } from '../utils/goalMonth';
import { isMonthGoal, monthProgress, paceOf } from '../utils/goalPlan';
import { approvedUnits, daysBetween, entriesOf, monthDays, plainUnit, round2, shiftDay } from './data';
import type { GoalRow, PracticeData } from './data';
import { round4, sameName, toMainUnit } from './readingChain';

/*
 * What the screens read, worked out from the practice family's goals and entries. The maths is
 * goalPlan.ts; what counts follows dashboardService, streakService, recentPaceService,
 * seasonService and bigGoalService on the server.
 */

/** How long a goal that ended in the month before stays on Today. */
const JUST_ENDED_DAYS = 7;

const clampDay = (day: string, first: string, last: string) => (day < first ? first : day > last ? last : day);

/** Where a goal stands: the amount so far, or the latest reading (its start without one). */
function standing(goal: GoalRow, entries: ProgressEntry[]): number {
  if (goal.goal_type === 'measurement') return entries[entries.length - 1]?.value ?? goal.start_value ?? goal.target_value;
  return round4(entries.reduce((sum, e) => sum + e.value, 0));
}

function monthOf(goal: GoalRow, periodKey: string, before: number, current: number, day: string) {
  if (isMonthGoal(goal)) return null;
  const month = monthProgress(goal, periodKey, before, current, day);
  return month && { ...month, percentage: month.percentage === null ? null : round2(month.percentage) };
}

/** For a goal that is not active, what is waiting or refused and what the admin said. */
function approvalOf(data: PracticeData, goal: GoalRow) {
  const none = { status_reason: null, status_note: null, status_decided_by: null, status_decided_at: null };
  if (goal.status === 'active') return { status: goal.status, ...none };
  const type = data.types.find((t) => t.id === goal.category_id);
  const newType = type?.status !== 'approved';
  const status_reason = newType ? ('new_type' as const) : ('new_unit' as const);
  if (goal.status === 'pending') return { status: goal.status, ...none, status_reason };
  const decided = newType ? type : type.units.filter((u) => u.status === 'rejected' && sameName(u.name, goal.unit)).pop();
  return {
    status: goal.status,
    status_reason,
    status_note: decided?.note ?? null,
    status_decided_by: data.members.find((m) => m.id === decided?.decided_by)?.display_name ?? null,
    status_decided_at: decided?.decided_at ?? null,
  };
}

/** A goal's type: its approved units, or all of them while the type itself is not approved. */
function categoryOf(data: PracticeData, goal: GoalRow): GoalWithProgress['category'] {
  const type = data.types.find((t) => t.id === goal.category_id);
  if (!type) return null;
  return { id: type.id, name: type.name, units: type.status === 'approved' ? approvedUnits(type) : type.units.map(plainUnit) };
}

const slimEntry = ({ id, value, logged_for, note, logged_unit, logged_value, is_change }: ProgressEntry) => ({
  id, value, logged_for, note, logged_unit, logged_value, is_change,
});

export function goalOn(data: PracticeData, goal: GoalRow, periodKey: string, day: string): GoalWithProgress {
  const soFar = entriesOf(data, goal.id).filter((e) => e.logged_for <= day);
  const current = standing(goal, soFar);
  const before = standing(goal, soFar.filter((e) => e.logged_for < `${periodKey}-01`));
  const pace = paceOf(goal, current, day);
  const newestFirst = soFar.reverse().map(slimEntry);
  const dayEntries = newestFirst.filter((e) => e.logged_for === day);
  const likers = data.cheers.filter((c) => c.goal_id === goal.id && c.day === day).map((c) => c.user_id);
  const season = data.seasons.find((s) => s.id === goal.season_id);
  const big = data.bigGoals.find((b) => b.id === goal.big_goal_id);
  return {
    id: goal.id,
    user_id: goal.user_id,
    category_id: goal.category_id,
    period_key: goal.period_key,
    start_date: goal.start_date,
    end_date: goal.end_date,
    schedule: goal.schedule,
    season: season ? { id: season.id, name: season.name } : null,
    big_goal: big ? { id: big.id, title: big.title } : null,
    month: monthOf(goal, periodKey, before, current, day),
    created_at: goal.created_at,
    title: goal.title,
    category: categoryOf(data, goal),
    target_value: goal.target_value,
    unit: goal.unit,
    frequency_type: goal.frequency_type,
    goal_type: goal.goal_type,
    start_value: goal.start_value,
    current_value: current,
    expected_value: pace.expected,
    percentage: round2(pace.percentage),
    on_track: pace.onTrack,
    recent_entries: newestFirst.slice(0, 5),
    day_entries: dayEntries,
    day_entry_count: dayEntries.length,
    like_count: likers.length,
    liked_by: likers,
    ...approvalOf(data, goal),
  };
}

/** The days a member logged anything or closed out. */
function activeDays(data: PracticeData, userId: string): Set<string> {
  const mine = new Set(data.goals.filter((g) => g.user_id === userId).map((g) => g.id));
  return new Set([
    ...data.entries.filter((e) => mine.has(e.goal_id)).map((e) => e.logged_for),
    ...data.closeOuts.filter((c) => c.user_id === userId).map((c) => c.day),
  ]);
}

/** Days in a row with a log or close-out up to `day`, or up to the day before while `day` has none yet. */
export function streakOn(data: PracticeData, userId: string, day: string): number {
  const active = activeDays(data, userId);
  let streak = 0;
  for (let d = active.has(day) ? day : shiftDay(day, -1); active.has(d); d = shiftDay(d, -1)) streak++;
  return streak;
}

function challengeInfo(data: PracticeData, today: string): ActiveChallengeInfo | null {
  const c = data.challenge;
  if (!c) return null;
  const nameOf = (id: string | null) => data.members.find((m) => m.id === id)?.display_name ?? null;
  return {
    id: c.id,
    end_date: c.end_date,
    days_remaining: Math.max(daysBetween(today, c.end_date), 0),
    total_days: daysBetween(c.start_date, c.end_date) + 1,
    status: 'active',
    gift_card_name: c.gift_card_name,
    gift_card_amount: c.gift_card_amount,
    leader_id: c.leader_id,
    leader_name: nameOf(c.leader_id),
    leader_set_by_name: nameOf(c.leader_set_by),
    leader_set_at: c.leader_set_at,
  };
}

/**
 * One member's dashboard on `day`, or with `history` the month looked back on. `activeOnly` leaves
 * out goals waiting for approval, which are private to their owner.
 */
export function personalDashboard(
  data: PracticeData,
  userId: string,
  periodKey: string,
  day: string,
  options: { activeOnly?: boolean; history?: boolean } = {},
): PersonalDashboardResponse {
  const { first, last } = monthDays(periodKey);
  const viewed = options.history && day > last ? last : day;
  const inMonth = clampDay(viewed, first, last);
  const today = localToday();
  const daysElapsed = Number(inMonth.slice(8, 10));

  const all = data.goals
    .filter((g) => g.user_id === userId && (!options.activeOnly || g.status === 'active'))
    .map((g) => goalOn(data, g, periodKey, viewed));
  const latestEnd = (a: GoalWithProgress, b: GoalWithProgress) => b.end_date.localeCompare(a.end_date);
  const over = all.filter((g) => g.status !== 'rejected').sort(latestEnd);
  const lists = options.history
    ? { goals: all.filter((g) => g.start_date <= last && g.end_date >= first), upcoming: [], ended: [], just_ended: [] }
    : {
        goals: all.filter((g) => g.start_date <= inMonth && g.end_date >= inMonth),
        upcoming: all.filter((g) => g.start_date > inMonth).sort((a, b) => a.start_date.localeCompare(b.start_date)),
        ended: over.filter((g) => g.end_date >= first && g.end_date < inMonth),
        // A one-month goal's result is on the New month screen
        just_ended: over.filter(
          (g) => g.end_date < first && g.end_date >= shiftDay(inMonth, -JUST_ENDED_DAYS) && (g.season !== null || !isMonthGoal(g)),
        ),
      };

  return {
    period_key: periodKey,
    days_in_month: Number(last.slice(8, 10)),
    days_elapsed: daysElapsed,
    weeks_elapsed: round2(daysElapsed / 7),
    // Entries logged ahead do not count for either of these until their day
    streak: streakOn(data, userId, day < today ? day : today),
    day_completed: data.closeOuts.some((c) => c.user_id === userId && c.day === viewed),
    selected_day: viewed,
    last_logged_on: [...activeDays(data, userId)].filter((d) => d <= today).sort().pop() ?? null,
    ...lists,
    active_challenge: challengeInfo(data, today),
  };
}

export function groupDashboard(data: PracticeData, periodKey: string, day: string): GroupDashboardResponse {
  const { first, last } = monthDays(periodKey);
  const inMonth = clampDay(day, first, last);
  const shown = data.goals
    .filter((g) => g.status === 'active' && g.start_date <= inMonth && g.end_date >= first)
    .map((g) => ({ ...goalOn(data, g, periodKey, day), recent_entries: [], day_entries: [] }));
  return {
    users: data.members.map(({ id, display_name, avatar_color }) => {
      const goals = shown.filter((g) => g.user_id === id);
      return {
        user: { id, display_name, avatar_color },
        goals: goals.filter((g) => g.end_date >= inMonth),
        ended: goals.filter((g) => g.end_date < inMonth),
      };
    }),
  };
}

/** The months a member's goals ran in, newest first, up to this one (or the month a later goal starts in). */
export function historyPeriods(data: PracticeData, userId: string): string[] {
  const thisMonth = localToday().slice(0, 7);
  const months = data.goals
    .filter((g) => g.user_id === userId && g.status === 'active')
    .flatMap((g) => goalMonths(g).filter((m, i) => i === 0 || m <= thisMonth));
  return [...new Set(months)].sort().reverse();
}

const WINDOW_DAYS = 28;
const MIN_DAYS = 7;

/** A member's daily average in a goal type over the last 28 days, in its main unit. */
export function recentPace(data: PracticeData, userId: string, typeId: string): RecentPace | null {
  const type = data.types.find((t) => t.id === typeId);
  if (!type) return null;
  const units = approvedUnits(type);
  const nothing: RecentPace = { days: WINDOW_DAYS, per_day: null, unit: (units.find((u) => u.is_main) ?? units[0])?.name ?? '' };
  if (type.goal_type === 'measurement') return nothing;

  const today = localToday();
  const entries = data.goals
    .filter((g) => g.user_id === userId && g.category_id === typeId)
    .flatMap((g) => entriesOf(data, g.id).map((e) => ({ day: e.logged_for, amount: toMainUnit(e.value, g.unit, units) })))
    .filter((e): e is { day: string; amount: number } => e.amount !== null && e.day <= today);
  if (entries.length === 0) return nothing;

  // The window ends yesterday until something is logged today
  const end = entries.some((e) => e.day === today) ? today : shiftDay(today, -1);
  const start = shiftDay(end, 1 - WINDOW_DAYS);
  const first = entries.reduce((min, e) => (e.day < min ? e.day : min), today);
  const days = Math.min(Math.max(daysBetween(first, end) + 1, MIN_DAYS), WINDOW_DAYS);
  const total = entries.reduce((sum, e) => (e.day >= start ? sum + e.amount : sum), 0);
  return total <= 0 ? { ...nothing, days } : { ...nothing, days, per_day: round2(total / days) };
}

/** The approved goal types, each with how many goals the family has in it this month. */
export function goalTypes(data: PracticeData): Category[] {
  const { first, last } = monthDays(localToday().slice(0, 7));
  return data.types
    .filter((t) => t.status === 'approved')
    .map((t) => ({
      id: t.id,
      name: t.name,
      icon: t.icon,
      sort_order: t.sort_order,
      goal_type: t.goal_type,
      units: approvedUnits(t),
      goals_this_month: data.goals.filter(
        (g) => g.category_id === t.id && g.status === 'active' && g.start_date <= last && g.end_date >= first,
      ).length,
    }));
}

export function seasonSummaries(data: PracticeData): SeasonSummary[] {
  return [...data.seasons]
    .sort((a, b) => a.start_date.localeCompare(b.start_date) || a.end_date.localeCompare(b.end_date))
    .map((season) => {
      const goals = data.goals.filter((g) => g.season_id === season.id && g.status === 'active');
      const people = data.members.filter((m) => goals.some((g) => g.user_id === m.id)).slice(0, 5);
      return {
        ...season,
        goal_count: goals.length,
        people: people.map(({ id, display_name, avatar_color }) => ({ id, display_name, avatar_color })),
      };
    });
}

/** A big goal's smaller goals; someone else sees only the active ones. */
export const smallerGoals = (data: PracticeData, bigGoalId: string, activeOnly: boolean): GoalRow[] =>
  data.goals.filter((g) => g.big_goal_id === bigGoalId && (!activeOnly || g.status === 'active'));

/** A member's big goals as `viewerId` sees them, oldest first. */
export function bigGoals(data: PracticeData, userId: string, viewerId: string): BigGoal[] {
  return data.bigGoals
    .filter((b) => b.user_id === userId)
    .map((b) => {
      const goals = smallerGoals(data, b.id, userId !== viewerId);
      return { ...b, goal_count: goals.length, goals_end_on: goals.map((g) => g.end_date).sort().pop() ?? null };
    });
}
