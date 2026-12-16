import { getDaysInMonth, parseISO, differenceInDays } from 'date-fns';
import { pool } from '../db/pool';
import { calcProgress } from './frequencyCalc';
import { getUserStreak } from './streakService';
import { getActiveChallenge } from './challengeService';
import { appToday } from './appClock';
import { categoryUnitsJson, parseUnits } from './categoryUnits';
import { CategoryUnit, FrequencyType, GoalStatus, GoalType } from '../types';

/**
 * The day a dashboard is for. Routes pass `reference_date` as UTC midnight; without one it is
 * today on the group's clock. `selectedDay` is that calendar date and `paceDay` the same date at
 * local midnight, which is what calcProgress counts days against (the month start is local
 * midnight too). Passing the UTC instant instead drops a day wherever the server clock is behind UTC.
 */
function viewedDay(referenceDate?: Date): { ref: Date; selectedDay: string; paceDay: Date } {
  const ref = referenceDate ?? new Date(`${appToday()}T00:00:00Z`);
  const selectedDay = ref.toISOString().split('T')[0];
  return { ref, selectedDay, paceDay: parseISO(selectedDay) };
}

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
}

interface GoalWithProgress {
  id: string;
  user_id: string;
  category_id: string | null;
  period_key: string;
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
  goals: GoalWithProgress[];
  active_challenge: ActiveChallengeInfo | null;
}

export interface GroupDashboardUserEntry {
  user: {
    id: string;
    display_name: string;
    avatar_color: string;
  };
  goals: GoalWithProgress[];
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
  period_key: string;
  /** YYYY-MM-01 */
  start_date: string;
  /** Inclusive: the viewed day clamped to the month */
  end_date: string;
  days: number;
  /** People with at least one convertible goal; total desc, then sort_order */
  members: GroupCompareMember[];
  /** Goals left out because their unit has no rate to the main unit */
  unconverted: { user: GroupDashboardUserEntry['user']; unit: string }[];
}

export async function getPersonalDashboard(
  userId: string,
  periodKey: string,
  referenceDate?: Date,
  options: { activeOnly?: boolean } = {},
): Promise<PersonalDashboardResponse> {
  const monthStart = parseISO(`${periodKey}-01`);
  const daysInMonth = getDaysInMonth(monthStart);
  const { ref, selectedDay, paceDay } = viewedDay(referenceDate);
  const monthEnd = new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 0);
  const clampedRef = paceDay < monthStart ? monthStart : paceDay > monthEnd ? monthEnd : paceDay;
  const daysElapsed = differenceInDays(clampedRef, monthStart) + 1;
  const weeksElapsed = Math.round((daysElapsed / 7) * 100) / 100;

  // Get all goals for this user+period. The owner also sees goals waiting for (or refused)
  // approval, with the decision that applies to them; `activeOnly` leaves those out (what others see).
  const goalsResult = await pool.query(
    `SELECT g.*, c.id AS cat_id, c.name AS cat_name, c.status AS cat_status,
            c.decision_note AS cat_note, c.decided_at AS cat_decided_at,
            (SELECT display_name FROM users WHERE id = c.decided_by) AS cat_decided_by,
            cu.decision_note AS unit_note, cu.decided_at AS unit_decided_at,
            (SELECT display_name FROM users WHERE id = cu.decided_by) AS unit_decided_by,
            ${categoryUnitsJson('c.id', 'display')} AS cat_units
     FROM goals g
     LEFT JOIN categories c ON g.category_id = c.id
     LEFT JOIN LATERAL (
       SELECT cu2.decision_note, cu2.decided_at, cu2.decided_by
       FROM category_units cu2
       WHERE cu2.category_id = g.category_id AND lower(cu2.name) = lower(g.unit)
       ORDER BY (cu2.status = 'rejected') = (g.status = 'rejected') DESC, cu2.created_at DESC
       LIMIT 1
     ) cu ON TRUE
     WHERE g.user_id = $1 AND g.period_key = $2${options.activeOnly ? " AND g.status = 'active'" : ''}
     ORDER BY g.created_at ASC`,
    [userId, periodKey],
  );

  const goals: GoalWithProgress[] = [];

  for (const row of goalsResult.rows) {
    let currentValue: number;
    if (row.goal_type === 'measurement') {
      // Latest entry up to the selected day
      const latestResult = await pool.query(
        `SELECT value FROM progress_entries
         WHERE goal_id = $1 AND logged_for <= $2
         ORDER BY logged_for DESC, created_at DESC
         LIMIT 1`,
        [row.id, selectedDay],
      );
      currentValue = latestResult.rows.length > 0
        ? parseFloat(latestResult.rows[0].value)
        : parseFloat(row.start_value ?? row.target_value);
    } else {
      // Sum of entries up to and including the selected day
      const sumResult = await pool.query(
        `SELECT COALESCE(SUM(value), 0) AS current_value FROM progress_entries
         WHERE goal_id = $1 AND logged_for <= $2`,
        [row.id, selectedDay],
      );
      currentValue = parseFloat(sumResult.rows[0].current_value);
    }

    // Recent 5 entries up to selected day
    const recentResult = await pool.query(
      `SELECT id, value, logged_for, note, logged_unit, logged_value FROM progress_entries
       WHERE goal_id = $1 AND logged_for <= $2
       ORDER BY logged_for DESC, created_at DESC
       LIMIT 5`,
      [row.id, selectedDay],
    );

    // Entries logged on exactly the selected day
    const dayResult = await pool.query(
      `SELECT id, value, logged_for, note, logged_unit, logged_value FROM progress_entries
       WHERE goal_id = $1 AND logged_for = $2
       ORDER BY created_at DESC`,
      [row.id, selectedDay],
    );

    const startValue = row.start_value != null ? parseFloat(row.start_value) : undefined;
    const calc = calcProgress(
      row.frequency_type as FrequencyType,
      currentValue,
      parseFloat(row.target_value),
      periodKey,
      paceDay,
      row.goal_type as GoalType,
      startValue,
    );

    goals.push({
      id: row.id,
      user_id: row.user_id,
      category_id: row.category_id ?? null,
      period_key: periodKey,
      title: row.title,
      category: categoryOf(row),
      target_value: parseFloat(row.target_value),
      unit: row.unit,
      frequency_type: row.frequency_type,
      goal_type: row.goal_type as GoalType,
      start_value: row.start_value != null ? parseFloat(row.start_value) : null,
      current_value: currentValue,
      expected_value: calc.expectedValue,
      percentage: Math.round(calc.percentage * 100) / 100,
      on_track: calc.onTrack,
      recent_entries: recentResult.rows,
      day_entries: dayResult.rows,
      day_entry_count: dayResult.rows.length,
      like_count: 0,
      liked_by: [],
      ...approvalOf(row),
    });
  }

  // Batch-load likes for all goals on selectedDay
  if (goals.length > 0) {
    const goalIds = goals.map((g) => g.id);
    const likesResult = await pool.query<{ goal_id: string; liker_user_id: string }>(
      `SELECT goal_id, liker_user_id
       FROM likes
       WHERE goal_id = ANY($1) AND liked_for = $2`,
      [goalIds, selectedDay],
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

  const streak = await getUserStreak(userId, ref);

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
  // days_since_log
  const userGroupResult = await pool.query(
    `SELECT group_id,
            GREATEST(
              (SELECT MAX(pe.logged_for) FROM progress_entries pe JOIN goals g ON g.id = pe.goal_id WHERE g.user_id = $1),
              (SELECT MAX(dc.completed_date) FROM daily_completions dc WHERE dc.user_id = $1)
            )::text AS last_logged_on
     FROM users WHERE id = $1`,
    [userId],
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
    days_in_month: daysInMonth,
    days_elapsed: daysElapsed,
    weeks_elapsed: weeksElapsed,
    streak,
    day_completed: dayCompleted,
    selected_day: selectedDay,
    last_logged_on: lastLoggedOn,
    goals,
    active_challenge: activeChallengeInfo,
  };
}

export async function getGroupDashboard(
  groupId: string,
  periodKey: string,
  referenceDate?: Date,
): Promise<GroupDashboardResponse> {
  const { selectedDay, paceDay } = viewedDay(referenceDate);

  const usersResult = await pool.query(
    `SELECT id, display_name, avatar_color FROM users WHERE group_id = $1 ORDER BY sort_order ASC`,
    [groupId],
  );

  const users: GroupDashboardUserEntry[] = [];

  for (const userRow of usersResult.rows) {
    const goalsResult = await pool.query(
      `SELECT g.*, c.id AS cat_id, c.name AS cat_name, ${categoryUnitsJson('c.id')} AS cat_units,
              CASE
                WHEN g.goal_type = 'measurement' THEN (
                  SELECT pe2.value
                  FROM progress_entries pe2
                  WHERE pe2.goal_id = g.id AND pe2.logged_for <= $3
                  ORDER BY pe2.logged_for DESC, pe2.created_at DESC
                  LIMIT 1
                )
                ELSE COALESCE(SUM(pe.value), 0)
              END AS current_value
       FROM goals g
       LEFT JOIN categories c ON g.category_id = c.id
       LEFT JOIN progress_entries pe ON pe.goal_id = g.id
         AND g.goal_type = 'accumulation'
         AND pe.logged_for <= $3
       WHERE g.user_id = $1 AND g.period_key = $2 AND g.status = 'active'
       GROUP BY g.id, c.id, c.name
       ORDER BY g.created_at ASC`,
      [userRow.id, periodKey, selectedDay],
    );

    const goals: GoalWithProgress[] = goalsResult.rows.map((row) => {
      const startValue = row.start_value != null ? parseFloat(row.start_value) : undefined;
      const rawCurrentValue = row.current_value;
      const currentValue = rawCurrentValue != null
        ? parseFloat(rawCurrentValue)
        : (startValue ?? parseFloat(row.target_value));
      const targetValue = parseFloat(row.target_value);
      const calc = calcProgress(
        row.frequency_type as FrequencyType,
        currentValue,
        targetValue,
        periodKey,
        paceDay,
        row.goal_type as GoalType,
        startValue,
      );
      return {
        id: row.id,
        user_id: row.user_id,
        category_id: row.category_id ?? null,
        period_key: periodKey,
        title: row.title,
        category: categoryOf(row),
        target_value: targetValue,
        unit: row.unit,
        frequency_type: row.frequency_type,
        goal_type: row.goal_type as GoalType,
        start_value: row.start_value != null ? parseFloat(row.start_value) : null,
        current_value: currentValue,
        expected_value: calc.expectedValue,
        percentage: Math.round(calc.percentage * 100) / 100,
        on_track: calc.onTrack,
        recent_entries: [],
        day_entries: [],
        day_entry_count: 0,
        like_count: 0,
        liked_by: [],
        ...NOT_DECIDED,
        status: 'active' as const,
      };
    });

    users.push({
      user: { id: userRow.id, display_name: userRow.display_name, avatar_color: userRow.avatar_color },
      goals,
    });
  }

  // Batch-load day entry counts and likes for all goals
  const allGoals = users.flatMap((u) => u.goals);
  if (allGoals.length > 0) {
    const goalIds = allGoals.map((g) => g.id);

    const [entryCounts, likesResult] = await Promise.all([
      pool.query<{ goal_id: string; count: number }>(
        `SELECT goal_id, COUNT(*)::int AS count
         FROM progress_entries
         WHERE goal_id = ANY($1) AND logged_for = $2
         GROUP BY goal_id`,
        [goalIds, selectedDay],
      ),
      pool.query<{ goal_id: string; liker_user_id: string }>(
        `SELECT goal_id, liker_user_id
         FROM likes
         WHERE goal_id = ANY($1) AND liked_for = $2`,
        [goalIds, selectedDay],
      ),
    ]);

    const entryCountMap = new Map<string, number>();
    for (const row of entryCounts.rows) {
      entryCountMap.set(row.goal_id, row.count);
    }

    const likersMap = new Map<string, string[]>();
    for (const row of likesResult.rows) {
      const existing = likersMap.get(row.goal_id) ?? [];
      existing.push(row.liker_user_id);
      likersMap.set(row.goal_id, existing);
    }

    for (const userEntry of users) {
      for (const goal of userEntry.goals) {
        goal.day_entry_count = entryCountMap.get(goal.id) ?? 0;
        const liked_by = likersMap.get(goal.id) ?? [];
        goal.liked_by = liked_by;
        goal.like_count = liked_by.length;
      }
    }
  }

  return { users };
}
