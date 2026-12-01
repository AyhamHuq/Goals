import { pool } from '../db/pool';
import { config } from '../config';
import { addDays, appToday, daysBetween, monthEnd, monthStart } from './appClock';
import { listMembers, type ManageMember } from './manageService';
import { averageByUser, groupGoalProgress } from './progressSnapshot';

export type InsightsRange = 'week' | 'month' | 'quarter' | 'all';
export const INSIGHTS_RANGES: readonly InsightsRange[] = ['week', 'month', 'quarter', 'all'];

export interface ResolvedRange {
  key: InsightsRange;
  from: string;
  to: string;
  /** The equal-length period just before, or null for "all time" */
  prev: { from: string; to: string } | null;
}

/** The date window for a range, and the one before it to compare against. `today` is on the group clock. */
export function resolveRange(key: InsightsRange, today: string, groupStart: string): ResolvedRange {
  if (key === 'week') {
    return { key, from: addDays(today, -6), to: today, prev: { from: addDays(today, -13), to: addDays(today, -7) } };
  }
  if (key === 'month') {
    const from = monthStart(today);
    const prevFrom = monthStart(today, 1);
    const sameDay = addDays(prevFrom, daysBetween(from, today));
    const prevTo = sameDay < monthEnd(prevFrom) ? sameDay : monthEnd(prevFrom);
    return { key, from, to: today, prev: { from: prevFrom, to: prevTo } };
  }
  if (key === 'quarter') {
    const from = monthStart(today, 2);
    const length = daysBetween(from, today) + 1;
    const prevTo = addDays(from, -1);
    return { key, from, to: today, prev: { from: addDays(prevTo, -(length - 1)), to: prevTo } };
  }
  return { key, from: groupStart < today ? groupStart : today, to: today, prev: null };
}

export interface Kpis {
  active: { count: number; total: number; most_inactive: { user_id: string; display_name: string; days: number } | null };
  avg_progress: { pct: number; prev_pct: number | null; delta: number | null; compare_label: string | null };
  entries: { count: number; prev: number | null; change_pct: number | null };
  closed_out: { pct: number; days: number; possible: number; prev_pct: number | null };
  cheers: { count: number; prev: number | null; change_pct: number | null };
}

export interface InsightsMember extends ManageMember {
  days_logged: number;
  days_possible: number;
  entries: number;
  avg_progress: number | null;
}

export const BUCKETS = ['morning', 'midday', 'evening', 'late'] as const;
export type Bucket = (typeof BUCKETS)[number];

export interface Insights {
  today: string;
  range: { key: InsightsRange; label: string; from: string; to: string; prev: { from: string; to: string; label: string } | null };
  kpis: Kpis;
  series: { granularity: 'day' | 'week'; points: Array<{ date: string; entries: number; closed_out: number }> };
  when: { cells: number[][]; busiest: Bucket[] };
  reminder_hour: number;
  members: InsightsMember[];
}

const pct = (n: number, d: number) => (d > 0 ? Math.min(100, Math.round((n / d) * 100)) : 0);
const change = (cur: number, prev: number | null) =>
  prev == null || prev === 0 ? null : Math.round(((cur - prev) / prev) * 100);

const monthName = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleString('en-US', { month: 'long', timeZone: 'UTC' });

function labelFor(r: ResolvedRange): string {
  if (r.key === 'week') return 'This week';
  if (r.key === 'month') return monthName(r.from);
  if (r.key === 'quarter') return '3 months';
  return 'All time';
}

function prevLabelFor(r: ResolvedRange): string | null {
  if (!r.prev) return null;
  if (r.key === 'week') return 'last week';
  if (r.key === 'month') return monthName(r.prev.from);
  return 'the 3 months before';
}

interface Counts {
  entries: number;
  closed: number;
  active: number;
  cheers: number;
  possible: number;
}

/** Totals for one window: entries, closed-out days, who was active, cheers and member-days. */
async function countsFor(groupId: string, from: string, to: string): Promise<Counts> {
  const tz = config.timezone;
  const [entries, closed, active, cheers, possible] = await Promise.all([
    pool.query(
      `SELECT COUNT(*)::int AS n FROM progress_entries pe
       JOIN goals g ON g.id = pe.goal_id JOIN users u ON u.id = g.user_id
       WHERE u.group_id = $1 AND pe.logged_for BETWEEN $2 AND $3`,
      [groupId, from, to],
    ),
    pool.query(
      `SELECT COUNT(*)::int AS n FROM daily_completions dc JOIN users u ON u.id = dc.user_id
       WHERE u.group_id = $1 AND dc.completed_date BETWEEN $2 AND $3`,
      [groupId, from, to],
    ),
    pool.query(
      `SELECT COUNT(DISTINCT s.user_id)::int AS n FROM (
         SELECT g.user_id FROM progress_entries pe JOIN goals g ON g.id = pe.goal_id
         WHERE pe.logged_for BETWEEN $2 AND $3
         UNION
         SELECT user_id FROM daily_completions WHERE completed_date BETWEEN $2 AND $3
       ) s JOIN users u ON u.id = s.user_id WHERE u.group_id = $1`,
      [groupId, from, to],
    ),
    pool.query(
      `SELECT COUNT(*)::int AS n FROM likes l JOIN users u ON u.id = l.liker_user_id
       WHERE u.group_id = $1 AND (l.created_at AT TIME ZONE $4::text)::date BETWEEN $2 AND $3`,
      [groupId, from, to, tz],
    ),
    // Member-days: each member counts from the day they joined
    pool.query(
      `SELECT COALESCE(SUM(GREATEST(0, $3::date - GREATEST($2::date, (u.created_at AT TIME ZONE $4::text)::date) + 1)), 0)::int AS n
       FROM users u WHERE u.group_id = $1`,
      [groupId, from, to, tz],
    ),
  ]);
  return {
    entries: entries.rows[0].n,
    closed: closed.rows[0].n,
    active: active.rows[0].n,
    cheers: cheers.rows[0].n,
    possible: possible.rows[0].n,
  };
}

/** Average of everyone's average goal progress for the month of `asOf`, as of that day. */
async function avgProgress(groupId: string, asOf: string): Promise<number | null> {
  const goals = await groupGoalProgress(groupId, asOf.slice(0, 7), asOf);
  const perUser = [...averageByUser(goals).values()];
  if (perUser.length === 0) return null;
  return Math.round(perUser.reduce((a, b) => a + b, 0) / perUser.length);
}

/** Per-day entry and closed-out counts as a date → counts map. */
async function dailyCounts(groupId: string, from: string, to: string) {
  const [entries, closed] = await Promise.all([
    pool.query(
      `SELECT pe.logged_for::text AS d, COUNT(*)::int AS n FROM progress_entries pe
       JOIN goals g ON g.id = pe.goal_id JOIN users u ON u.id = g.user_id
       WHERE u.group_id = $1 AND pe.logged_for BETWEEN $2 AND $3 GROUP BY 1`,
      [groupId, from, to],
    ),
    pool.query(
      `SELECT dc.completed_date::text AS d, COUNT(*)::int AS n FROM daily_completions dc
       JOIN users u ON u.id = dc.user_id
       WHERE u.group_id = $1 AND dc.completed_date BETWEEN $2 AND $3 GROUP BY 1`,
      [groupId, from, to],
    ),
  ]);
  return {
    entries: new Map<string, number>(entries.rows.map((r) => [r.d, r.n])),
    closed: new Map<string, number>(closed.rows.map((r) => [r.d, r.n])),
  };
}

/** Day points up to 92 days; longer ranges are summed per week (Monday-based). */
function buildSeries(from: string, to: string, entries: Map<string, number>, closed: Map<string, number>) {
  const days = daysBetween(from, to) + 1;
  const granularity: 'day' | 'week' = days <= 92 ? 'day' : 'week';
  const points: Array<{ date: string; entries: number; closed_out: number }> = [];
  for (let i = 0; i < days; i++) {
    const date = addDays(from, i);
    const e = entries.get(date) ?? 0;
    const c = closed.get(date) ?? 0;
    if (granularity === 'day') {
      points.push({ date, entries: e, closed_out: c });
      continue;
    }
    const weekday = (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday = 0
    const last = points[points.length - 1];
    if (i === 0 || weekday === 0 || !last) points.push({ date, entries: e, closed_out: c });
    else {
      last.entries += e;
      last.closed_out += c;
    }
  }
  return { granularity, points };
}

/** Bucket × weekday counts of when entries were typed in (not the date they were logged for). */
async function whenPeopleLog(groupId: string, from: string, to: string) {
  const { rows } = await pool.query(
    `WITH t AS (
       SELECT pe.created_at AT TIME ZONE $4::text AS ts
       FROM progress_entries pe JOIN goals g ON g.id = pe.goal_id JOIN users u ON u.id = g.user_id
       WHERE u.group_id = $1 AND (pe.created_at AT TIME ZONE $4::text)::date BETWEEN $2 AND $3
     )
     SELECT EXTRACT(ISODOW FROM ts)::int AS dow,
            CASE WHEN EXTRACT(HOUR FROM ts) BETWEEN 5 AND 8 THEN 'morning'
                 WHEN EXTRACT(HOUR FROM ts) BETWEEN 9 AND 16 THEN 'midday'
                 WHEN EXTRACT(HOUR FROM ts) BETWEEN 17 AND 20 THEN 'evening'
                 ELSE 'late' END AS bucket,
            COUNT(*)::int AS n
     FROM t GROUP BY 1, 2`,
    [groupId, from, to, config.timezone],
  );
  const cells = BUCKETS.map(() => new Array<number>(7).fill(0));
  const totals = new Map<Bucket, number>();
  for (const r of rows) {
    const b = BUCKETS.indexOf(r.bucket);
    if (b < 0) continue;
    cells[b][r.dow % 7] += r.n; // ISODOW 7 (Sunday) -> column 0
    totals.set(r.bucket, (totals.get(r.bucket) ?? 0) + r.n);
  }
  const ranked = [...totals.entries()].sort((a, b) => b[1] - a[1]);
  const busiest: Bucket[] = [];
  if (ranked.length > 0) {
    busiest.push(ranked[0][0]);
    if (ranked[1] && ranked[1][1] >= ranked[0][1] * 0.75) busiest.push(ranked[1][0]);
  }
  return { cells, busiest };
}

/** Per member, for the window: entries, distinct days with any log, member-days available. */
async function memberRangeStats(groupId: string, from: string, to: string) {
  const { rows } = await pool.query(
    `SELECT u.id,
            (SELECT COUNT(*)::int FROM progress_entries pe JOIN goals g ON g.id = pe.goal_id
             WHERE g.user_id = u.id AND pe.logged_for BETWEEN $2 AND $3) AS entries,
            (SELECT COUNT(DISTINCT d)::int FROM (
               SELECT pe.logged_for AS d FROM progress_entries pe JOIN goals g ON g.id = pe.goal_id
               WHERE g.user_id = u.id AND pe.logged_for BETWEEN $2 AND $3
               UNION
               SELECT dc.completed_date FROM daily_completions dc
               WHERE dc.user_id = u.id AND dc.completed_date BETWEEN $2 AND $3
             ) x) AS days_logged,
            GREATEST(0, $3::date - GREATEST($2::date, (u.created_at AT TIME ZONE $4::text)::date) + 1)::int AS days_possible
     FROM users u WHERE u.group_id = $1`,
    [groupId, from, to, config.timezone],
  );
  return new Map(rows.map((r) => [r.id as string, r as { entries: number; days_logged: number; days_possible: number }]));
}

export async function getInsights(groupId: string, key: InsightsRange, now: Date = new Date()): Promise<Insights> {
  const today = appToday(now);
  const startRes = await pool.query<{ d: string | null }>(
    `SELECT LEAST(
        (SELECT MIN((created_at AT TIME ZONE $2::text)::date) FROM users WHERE group_id = $1),
        (SELECT MIN(pe.logged_for) FROM progress_entries pe JOIN goals g ON g.id = pe.goal_id
         JOIN users u ON u.id = g.user_id WHERE u.group_id = $1)
      )::text AS d`,
    [groupId, config.timezone],
  );
  const range = resolveRange(key, today, startRes.rows[0]?.d ?? today);

  const [cur, prev, daily, when, memberList, stats, avgNow, avgPrev, defaultHour] = await Promise.all([
    countsFor(groupId, range.from, range.to),
    range.prev ? countsFor(groupId, range.prev.from, range.prev.to) : Promise.resolve(null),
    dailyCounts(groupId, range.from, range.to),
    whenPeopleLog(groupId, range.from, range.to),
    listMembers(groupId, today),
    memberRangeStats(groupId, range.from, range.to),
    avgProgress(groupId, today),
    // Same point in last month, for "+6 vs October pace"
    key === 'all' ? Promise.resolve(null) : avgProgress(groupId, sameDayLastMonth(today)),
    pool.query<{ reminder_default_hour: number }>('SELECT reminder_default_hour FROM groups WHERE id = $1', [groupId]),
  ]);

  // Per-member average progress comes from the same snapshot as the KPI
  const goals = await groupGoalProgress(groupId, today.slice(0, 7), today);
  const perUserAvg = averageByUser(goals);

  const members: InsightsMember[] = memberList.map((m) => {
    const s = stats.get(m.id);
    return {
      ...m,
      entries: s?.entries ?? 0,
      days_logged: s?.days_logged ?? 0,
      days_possible: s?.days_possible ?? 0,
      avg_progress: perUserAvg.get(m.id) ?? null,
    };
  });

  const inactive = members.filter((m) => m.inactive).sort((a, b) => b.days_since_log - a.days_since_log)[0];
  const compareLabel = key === 'all' ? null : monthName(sameDayLastMonth(today));
  const prevPct = prev ? pct(prev.closed, prev.possible) : null;

  const hours = members.filter((m) => m.reminders_on).map((m) => m.reminder_hour);
  const reminderHour = mode(hours) ?? defaultHour.rows[0]?.reminder_default_hour ?? 20;

  return {
    today,
    range: {
      key,
      label: labelFor(range),
      from: range.from,
      to: range.to,
      prev: range.prev ? { ...range.prev, label: prevLabelFor(range) ?? '' } : null,
    },
    kpis: {
      active: {
        count: cur.active,
        total: members.length,
        most_inactive: inactive
          ? { user_id: inactive.id, display_name: inactive.display_name, days: inactive.days_since_log }
          : null,
      },
      avg_progress: {
        pct: avgNow ?? 0,
        prev_pct: avgPrev,
        delta: avgNow != null && avgPrev != null ? avgNow - avgPrev : null,
        compare_label: compareLabel,
      },
      entries: { count: cur.entries, prev: prev?.entries ?? null, change_pct: change(cur.entries, prev?.entries ?? null) },
      closed_out: { pct: pct(cur.closed, cur.possible), days: cur.closed, possible: cur.possible, prev_pct: prevPct },
      cheers: { count: cur.cheers, prev: prev?.cheers ?? null, change_pct: change(cur.cheers, prev?.cheers ?? null) },
    },
    series: buildSeries(range.from, range.to, daily.entries, daily.closed),
    when,
    reminder_hour: reminderHour,
    members,
  };
}

/** The same day of the previous month, clamped to that month's length. */
export function sameDayLastMonth(today: string): string {
  const prevFrom = monthStart(today, 1);
  const candidate = addDays(prevFrom, daysBetween(monthStart(today), today));
  return candidate < monthEnd(prevFrom) ? candidate : monthEnd(prevFrom);
}

function mode(values: number[]): number | null {
  if (values.length === 0) return null;
  const counts = new Map<number, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
}
