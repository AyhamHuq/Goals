import { config } from '../config';
import { pool } from '../db/pool';
import { isMonthGoal, paceOf } from './goalPlan';
import type { GoalSchedule, MonthProgress } from './goalPlan';
import { GOAL_DATE_COLUMNS, arrivedBySql, goalValues, monthBounds, monthOf, overlapsSql, planGoalOf } from './goalDates';
import type { GoalValues, PlanRow } from './goalDates';
import { getUserStreak } from './streakService';
import { getActiveChallenge } from './challengeService';
import { addDays, appToday } from './appClock';
import { categoryUnitsJson, parseUnits } from './categoryUnits';
import { CategoryUnit, FrequencyType, GoalStatus, GoalType } from '../types';

/**
 * The calendar day a dashboard is for. Routes pass `reference_date` as UTC midnight; without one
 * it is today on the group's clock. It can be a day ahead.
 */
function viewedDay(referenceDate?: Date): string {
  return referenceDate ? referenceDate.toISOString().slice(0, 10) : appToday();
}

/** The day the streak is counted to: the viewed one, or today while looking ahead. */
async function streakDay(userId: string, viewed: string): Promise<string> {
  const groupToday = appToday();
  if (viewed <= groupToday) return viewed;
  // Perhaps not ahead for this member: their own clock can be a day past the group's
  const { rows } = await pool.query<{ timezone: string | null }>('SELECT timezone FROM users WHERE id = $1', [userId]);
  const own = appToday(new Date(), rows[0]?.timezone ?? config.timezone);
  const today = own > groupToday ? own : groupToday;
  return viewed < today ? viewed : today;
}

/** How long a goal that ended in the month before stays on Today. */
const JUST_ENDED_DAYS = 7;

/** `day` moved into the month from `first` to `last`. */
const clampDay = (day: string, first: string, last: string): string => (day < first ? first : day > last ? last : day);

/** The `category` of a goal row selected with cat_id / cat_name / cat_units. */
function categoryOf(row: {
  cat_id: string | null;
  cat_name: string | null;
  cat_units?: unknown;
}): GoalWithProgress['category'] {
  return row.cat_id ? { id: row.cat_id, name: row.cat_name as string, units: parseUnits(row.cat_units) } : null;
}

const NOT_DECIDED = {
  status_reason: null,
  status_note: null,
  status_decided_by: null,
  status_decided_at: null,
} as const;

const toIso = (value: unknown): string | null =>
  value == null ? null : new Date(value as string | Date).toISOString();

/**
 * The approval fields of a goal row: for a goal that is not active, whether its type or only its
 * unit is the problem, and (when rejected) the admin's note and decision.
 */
function approvalOf(row: {
  status?: string | null;
  cat_status?: string | null;
  cat_note?: string | null;
  cat_decided_at?: unknown;
  cat_decided_by?: string | null;
  unit_note?: string | null;
  unit_decided_at?: unknown;
  unit_decided_by?: string | null;
}): Pick<GoalWithProgress, 'status' | 'status_reason' | 'status_note' | 'status_decided_by' | 'status_decided_at'> {
  const status = (row.status ?? 'active') as GoalStatus;
  if (status === 'active') return { status, ...NOT_DECIDED };

  const typeIsTheProblem = row.cat_status != null && row.cat_status !== 'approved';
  const status_reason = typeIsTheProblem ? 'new_type' : 'new_unit';
  if (status === 'pending') return { status, ...NOT_DECIDED, status_reason };

  return {
    status,
    status_reason,
    status_note: (typeIsTheProblem ? row.cat_note : row.unit_note) ?? null,
    status_decided_by: (typeIsTheProblem ? row.cat_decided_by : row.unit_decided_by) ?? null,
    status_decided_at: toIso(typeIsTheProblem ? row.cat_decided_at : row.unit_decided_at),
  };
}

interface ProgressEntrySlim {
  id: string;
  value: number;
  logged_for: string;
  note: string | null;
  logged_unit: string | null;
  logged_value: number | null;
  /** Logged as a change from the reading before (logged_value, signed, in logged_unit) */
  is_change: boolean;
}

interface GoalWithProgress {
  id: string;
  user_id: string;
  category_id: string | null;
  period_key: string;
  /** YYYY-MM-DD, both inclusive */
  start_date: string;
  end_date: string;
  schedule: GoalSchedule | null;
  season: { id: string; name: string } | null;
  /** The big goal this is a smaller goal of */
  big_goal: { id: string; title: string } | null;
  /** The goal's share of the month asked for; null for a goal that is exactly one calendar month */
  month: MonthProgress | null;
  /** When the goal was made: a month's goals can be set ahead of it */
  created_at: string | null;
  title: string;
  category: { id: string; name: string; units: CategoryUnit[] } | null;
  target_value: number;
  unit: string;
  frequency_type: FrequencyType;
  goal_type: GoalType;
  start_value: number | null;
  current_value: number;
  expected_value: number | null;
  percentage: number;
  on_track: boolean | null;
  recent_entries: ProgressEntrySlim[];
  day_entries: ProgressEntrySlim[];
  day_entry_count: number;
  like_count: number;
  liked_by: string[];
  /** 'pending': waiting for an admin; 'rejected': not approved. Only the owner ever sees these. */
  status: GoalStatus;
  /** What is pending or rejected: the goal's type, or just its unit */
  status_reason: 'new_type' | 'new_unit' | null;
  /** The admin's note, when rejected */
  status_note: string | null;
  status_decided_by: string | null;
  status_decided_at: string | null;
}

export interface ActiveChallengeInfo {
  id: string;
  end_date: string;
  days_remaining: number;
  total_days: number;
  status: 'active' | 'judging';
  gift_card_name: string | null;
  gift_card_amount: string | null;
  leader_id: string | null;
  leader_name: string | null;
  /** Who picked the leader and when; null until the admin has picked one */
  leader_set_by_name: string | null;
  leader_set_at: string | null;
}

export interface PersonalDashboardResponse {
  period_key: string;
  days_in_month: number;
  days_elapsed: number;
  weeks_elapsed: number;
  streak: number;
  day_completed: boolean;
  selected_day: string;
  /** YYYY-MM-DD: the last day this member logged progress or closed out, in any month; null if never */
  last_logged_on: string | null;
  /** Goals running on the viewed day (in History: every goal that ran in the month) */
  goals: GoalWithProgress[];
  /** Goals that start after the viewed day, soonest first; empty in History */
  upcoming: GoalWithProgress[];
  /** Goals that ended earlier in the viewed month, latest first; empty in History */
  ended: GoalWithProgress[];
  /**
   * Longer goals that ended in the month before, in the week up to the viewed day, latest first.
   * They have no part in this month; without them a goal to the 31st is gone on the 1st.
   */
  just_ended: GoalWithProgress[];
  active_challenge: ActiveChallengeInfo | null;
}

export interface GroupDashboardUserEntry {
  user: {
    id: string;
    display_name: string;
    avatar_color: string;
  };
  goals: GoalWithProgress[];
  /** Goals that ended earlier in the viewed month: they still count in its average */
  ended: GoalWithProgress[];
}

export interface GroupDashboardResponse {
  users: GroupDashboardUserEntry[];
}

/** One person's logged amounts in a goal type, in the type's main unit. */
export interface GroupCompareMember {
  user: GroupDashboardUserEntry['user'];
  /** Goals of this type whose unit converts, added up */
  goal_count: number;
  /** Main-unit logged amount or signed measurement change per day, starting on day 1 */
  daily: number[];
  total: number;
}

/** GET /api/dashboard/group/compare: everyone's amounts in one goal type, for the race view. */
export interface GroupCompareResponse {
  /** Approved units, main first; to_base null = no rate yet */
  category: { id: string; name: string; units: CategoryUnit[] };
  /** The month compared; null over a season */
  period_key: string | null;
  season: { id: string; name: string } | null;
  /** The first day of the month or season */
  start_date: string;
  /** Inclusive: the viewed day clamped to the month or season */
  end_date: string;
  days: number;
  /** People with at least one convertible goal; total desc, then sort_order */
  members: GroupCompareMember[];
  /** Goals left out because their unit has no rate to the main unit */
  unconverted: { user: GroupDashboardUserEntry['user']; unit: string }[];
}

/** A goal row joined with its category and season. */
type ApprovalRow = Parameters<typeof approvalOf>[0];
interface GoalRow extends PlanRow, ApprovalRow {
  id: string;
  user_id: string;
  category_id: string | null;
  period_key: string;
  title: string;
  unit: string;
  created_at?: Date;
  season_id: string | null;
  season_name: string | null;
  cat_id: string | null;
  cat_name: string | null;
  cat_units?: unknown;
  big_id: string | null;
  big_title: string | null;
}

const BIG_GOAL_COLUMNS = 'bg.id AS big_id, bg.title AS big_title';
const SEASON_COLUMNS = 's.id AS season_id, s.name AS season_name';

/** A goal row as the dashboards send it, before entries and likes are filled in. */
function toGoal(row: GoalRow, values: GoalValues, periodKey: string, day: string): GoalWithProgress {
  const plan = planGoalOf(row);
  const pace = paceOf(plan, values.current, day);
  return {
    id: row.id,
    user_id: row.user_id,
    category_id: row.category_id ?? null,
    period_key: row.period_key,
    start_date: plan.start_date,
    end_date: plan.end_date,
    schedule: plan.schedule,
    season: row.season_id ? { id: row.season_id, name: row.season_name! } : null,
    big_goal: row.big_id ? { id: row.big_id, title: row.big_title! } : null,
    month: monthOf(plan, periodKey, values, day),
    created_at: toIso(row.created_at),
    title: row.title,
    category: categoryOf(row),
    target_value: plan.target_value,
    unit: row.unit,
    frequency_type: plan.frequency_type,
    goal_type: plan.goal_type,
    start_value: plan.start_value,
    current_value: values.current,
    expected_value: pace.expected,
    percentage: Math.round(pace.percentage * 100) / 100,
    on_track: pace.onTrack,
    recent_entries: [],
    day_entries: [],
    day_entry_count: 0,
    like_count: 0,
    liked_by: [],
    ...approvalOf(row),
  };
}

/** The values of the goals in `rows` as of `day`, and as each goal built from them. */
async function withProgress(rows: GoalRow[], periodKey: string, day: string): Promise<GoalWithProgress[]> {
  const plans = rows.map((row) => ({ id: row.id as string, ...planGoalOf(row) }));
  const values = await goalValues(plans, day, monthBounds(periodKey).first);
  return rows.map((row) => toGoal(row, values.get(row.id)!, periodKey, day));
}

/** Likes on `day` for every goal in `goals`, in one query. */
async function addLikes(goals: GoalWithProgress[], day: string): Promise<void> {
  if (goals.length === 0) return;
  const likesResult = await pool.query<{ goal_id: string; liker_user_id: string }>(
    `SELECT goal_id, liker_user_id
     FROM likes
     WHERE goal_id = ANY($1) AND liked_for = $2`,
    [goals.map((g) => g.id), day],
  );
  const likersMap = new Map<string, string[]>();
  for (const row of likesResult.rows) {
    const existing = likersMap.get(row.goal_id) ?? [];
    existing.push(row.liker_user_id);
    likersMap.set(row.goal_id, existing);
  }
  for (const goal of goals) {
    const liked_by = likersMap.get(goal.id) ?? [];
    goal.liked_by = liked_by;
    goal.like_count = liked_by.length;
  }
}

/** Each goal's five most recent entries up to `day`, and the entries logged on `day` itself. */
async function addEntries(goals: GoalWithProgress[], day: string): Promise<void> {
  if (goals.length === 0) return;
  const ids = goals.map((g) => g.id);
  const [recent, onDay] = await Promise.all([
    pool.query<ProgressEntrySlim & { goal_id: string }>(
      `SELECT goal_id, id, value, logged_for, note, logged_unit, logged_value, is_change
       FROM (
         SELECT pe.*, ROW_NUMBER() OVER (PARTITION BY goal_id ORDER BY logged_for DESC, created_at DESC) AS n
         FROM progress_entries pe
         WHERE goal_id = ANY($1) AND logged_for <= $2
       ) ranked
       WHERE n <= 5
       ORDER BY goal_id, n`,
      [ids, day],
    ),
    pool.query<ProgressEntrySlim & { goal_id: string }>(
      `SELECT goal_id, id, value, logged_for, note, logged_unit, logged_value, is_change FROM progress_entries
       WHERE goal_id = ANY($1) AND logged_for = $2
       ORDER BY created_at DESC`,
      [ids, day],
    ),
  ]);
  const byId = new Map(goals.map((g) => [g.id, g]));
  for (const { goal_id, ...entry } of recent.rows) byId.get(goal_id)!.recent_entries.push(entry);
  for (const { goal_id, ...entry } of onDay.rows) byId.get(goal_id)!.day_entries.push(entry);
  for (const goal of goals) goal.day_entry_count = goal.day_entries.length;
}

/** A goal as its owner reads it: season, type, big goal, and the admin's decision if not active. */
const OWNER_GOALS_SQL = `SELECT g.*, ${GOAL_DATE_COLUMNS}, ${SEASON_COLUMNS}, ${BIG_GOAL_COLUMNS},
            c.id AS cat_id, c.name AS cat_name, c.status AS cat_status,
            c.decision_note AS cat_note, c.decided_at AS cat_decided_at,
            (SELECT display_name FROM users WHERE id = c.decided_by) AS cat_decided_by,
            cu.decision_note AS unit_note, cu.decided_at AS unit_decided_at,
            (SELECT display_name FROM users WHERE id = cu.decided_by) AS unit_decided_by,
            ${categoryUnitsJson('c.id', 'display')} AS cat_units
     FROM goals g
     LEFT JOIN seasons s ON s.id = g.season_id
     LEFT JOIN big_goals bg ON bg.id = g.big_goal_id
     LEFT JOIN categories c ON g.category_id = c.id
     LEFT JOIN LATERAL (
       SELECT cu2.decision_note, cu2.decided_at, cu2.decided_by
       FROM category_units cu2
       WHERE cu2.category_id = g.category_id AND lower(cu2.name) = lower(g.unit)
       ORDER BY (cu2.status = 'rejected') = (g.status = 'rejected') DESC, cu2.created_at DESC
       LIMIT 1
     ) cu ON TRUE`;

/**
 * Every smaller goal of a big goal as it stands on `day`, whenever it runs, oldest first. The
 * caller has checked that the big goal may be read.
 */
export async function getBigGoalGoals(bigGoalId: string, day: string, activeOnly: boolean): Promise<GoalWithProgress[]> {
  const { rows } = await pool.query(
    `${OWNER_GOALS_SQL}
     WHERE g.big_goal_id = $1${activeOnly ? " AND g.status = 'active'" : ''}
     ORDER BY g.created_at ASC`,
    [bigGoalId],
  );
  const goals = await withProgress(rows, day.slice(0, 7), day);
  await addEntries(goals, day);
  await addLikes(goals, day);
  return goals;
}

/**
 * One member's dashboard for a month. `goals` are those running on the viewed day, clamped into
 * the month (so a one-month goal shows whenever its month is on screen). With `history` it is the
 * month looked back on instead: every goal that ran in it, as it stood on the month's last day (or
 * today, for the month still running).
 */
export async function getPersonalDashboard(
  userId: string,
  periodKey: string,
  referenceDate?: Date,
  options: { activeOnly?: boolean; history?: boolean } = {},
): Promise<PersonalDashboardResponse> {
  const { first, last } = monthBounds(periodKey);
  const viewed = viewedDay(referenceDate);
  // Looking back, nothing after the month counts
  const selectedDay = options.history && viewed > last ? last : viewed;
  const inMonth = clampDay(selectedDay, first, last);
  const daysElapsed = Number(inMonth.slice(8, 10));
  const weeksElapsed = Math.round((daysElapsed / 7) * 100) / 100;

  // Every goal of this user that has not ended before the month (History: that ran in it), and those
  // that ended in the week before it. The
  // owner also sees goals waiting for (or refused) approval, with the decision that applies to
  // them; `activeOnly` leaves those out (what others see).
  const goalsResult = await pool.query(
    `${OWNER_GOALS_SQL}
     WHERE g.user_id = $1 AND g.end_date >= $2::date${options.history ? ' AND g.start_date <= $3::date' : ''}${
       options.activeOnly ? " AND g.status = 'active'" : ''
     }
     ORDER BY g.created_at ASC`,
    options.history ? [userId, first, last] : [userId, addDays(first, -JUST_ENDED_DAYS)],
  );

  const all = await withProgress(goalsResult.rows, periodKey, selectedDay);
  let goals = all;
  let upcoming: GoalWithProgress[] = [];
  let ended: GoalWithProgress[] = [];
  let justEnded: GoalWithProgress[] = [];
  if (!options.history) {
    goals = all.filter((g) => g.start_date <= inMonth && g.end_date >= inMonth);
    // Sorting is stable, so goals with the same date stay oldest first
    upcoming = all.filter((g) => g.start_date > inMonth).sort((a, b) => a.start_date.localeCompare(b.start_date));
    ended = all
      .filter((g) => g.end_date >= first && g.end_date < inMonth && g.status !== 'rejected')
      .sort((a, b) => b.end_date.localeCompare(a.end_date));
    const since = addDays(inMonth, -JUST_ENDED_DAYS);
    justEnded = all
      .filter((g) => g.end_date < first && g.end_date >= since && g.status !== 'rejected')
      // A one-month goal's result is on the New month screen
      .filter((g) => g.season !== null || !isMonthGoal(g))
      .sort((a, b) => b.end_date.localeCompare(a.end_date));
  }

  const shown = [...goals, ...upcoming, ...ended, ...justEnded];
  await addEntries(shown, selectedDay);
  await addLikes(shown, selectedDay);

  const streak = await getUserStreak(userId, new Date(`${await streakDay(userId, viewed)}T00:00:00Z`));

  // Check if user marked this day as done
  const completionResult = await pool.query(
    `SELECT 1 FROM daily_completions WHERE user_id = $1 AND completed_date = $2 LIMIT 1`,
    [userId, selectedDay],
  );
  const dayCompleted = completionResult.rows.length > 0;

  // Check for active gift card challenge
  let activeChallengeInfo: ActiveChallengeInfo | null = null;
  // The same row also gives the last day anything was logged or closed out, in any month (the
  // "Welcome back" screen needs it whichever period is on screen); same rule as Manage group's
  // days_since_log. Entries logged ahead are not there yet.
  const userGroupResult = await pool.query(
    `SELECT u.group_id,
            GREATEST(
              (SELECT MAX(pe.logged_for) FROM progress_entries pe JOIN goals g ON g.id = pe.goal_id
               WHERE g.user_id = $1 AND pe.logged_for <= ${arrivedBySql('u', '$2', '$3')}),
              (SELECT MAX(dc.completed_date) FROM daily_completions dc WHERE dc.user_id = $1)
            )::text AS last_logged_on
     FROM users u WHERE u.id = $1`,
    [userId, appToday(), config.timezone],
  );
  const lastLoggedOn: string | null = userGroupResult.rows[0]?.last_logged_on ?? null;
  if (userGroupResult.rows.length > 0) {
    const activeChallenge = await getActiveChallenge(userGroupResult.rows[0].group_id);
    if (activeChallenge && (activeChallenge.status === 'active' || activeChallenge.status === 'judging')) {
      activeChallengeInfo = {
        id: activeChallenge.id,
        end_date: activeChallenge.end_date,
        days_remaining: activeChallenge.days_remaining,
        total_days: activeChallenge.total_days,
        status: activeChallenge.status,
        gift_card_name: activeChallenge.gift_card_name,
        gift_card_amount: activeChallenge.gift_card_amount,
        leader_id: activeChallenge.leader_id,
        leader_name: activeChallenge.leader_name,
        leader_set_by_name: activeChallenge.leader_set_by_name,
        leader_set_at: activeChallenge.leader_set_at,
      };
    }
  }

  return {
    period_key: periodKey,
    days_in_month: Number(last.slice(8, 10)),
    days_elapsed: daysElapsed,
    weeks_elapsed: weeksElapsed,
    streak,
    day_completed: dayCompleted,
    selected_day: selectedDay,
    last_logged_on: lastLoggedOn,
    goals,
    upcoming,
    ended,
    just_ended: justEnded,
    active_challenge: activeChallengeInfo,
  };
}

export async function getGroupDashboard(
  groupId: string,
  periodKey: string,
  referenceDate?: Date,
): Promise<GroupDashboardResponse> {
  const { first, last } = monthBounds(periodKey);
  const selectedDay = viewedDay(referenceDate);

  const usersResult = await pool.query(
    `SELECT id, display_name, avatar_color FROM users WHERE group_id = $1 ORDER BY sort_order ASC`,
    [groupId],
  );

  // Everyone's active goals that run on the viewed day, clamped into the month, or ended before it
  const inMonth = clampDay(selectedDay, first, last);
  const goalsResult = await pool.query(
    `SELECT g.*, ${GOAL_DATE_COLUMNS}, ${SEASON_COLUMNS}, ${BIG_GOAL_COLUMNS},
            c.id AS cat_id, c.name AS cat_name, ${categoryUnitsJson('c.id')} AS cat_units
     FROM goals g
     JOIN users u ON u.id = g.user_id
     LEFT JOIN seasons s ON s.id = g.season_id
     LEFT JOIN big_goals bg ON bg.id = g.big_goal_id
     LEFT JOIN categories c ON g.category_id = c.id
     WHERE u.group_id = $1 AND ${overlapsSql('$2', '$3')} AND g.status = 'active'
     ORDER BY g.created_at ASC`,
    [groupId, first, inMonth],
  );
  const allGoals = await withProgress(goalsResult.rows, periodKey, selectedDay);

  // Batch-load day entry counts and likes for all goals
  if (allGoals.length > 0) {
    const entryCounts = await pool.query<{ goal_id: string; count: number }>(
      `SELECT goal_id, COUNT(*)::int AS count
       FROM progress_entries
       WHERE goal_id = ANY($1) AND logged_for = $2
       GROUP BY goal_id`,
      [allGoals.map((g) => g.id), selectedDay],
    );
    const entryCountMap = new Map(entryCounts.rows.map((r) => [r.goal_id, r.count]));
    for (const goal of allGoals) goal.day_entry_count = entryCountMap.get(goal.id) ?? 0;
    await addLikes(allGoals, selectedDay);
  }

  return {
    users: usersResult.rows.map((u) => ({
      user: { id: u.id, display_name: u.display_name, avatar_color: u.avatar_color },
      goals: allGoals.filter((g) => g.user_id === u.id && g.end_date >= inMonth),
      ended: allGoals.filter((g) => g.user_id === u.id && g.end_date < inMonth),
    })),
  };
}
