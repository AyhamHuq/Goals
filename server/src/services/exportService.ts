import { strToU8, zipSync } from 'fflate';
import { pool } from '../db/pool';
import { config } from '../config';
import { monthEnd, monthStart } from './appClock';
import { GOAL_DATE_COLUMNS, overlapsSql } from './goalDates';
import { isUuid } from './accessService';

export const EXPORT_FILES = ['activity', 'goals', 'weekly', 'challenges'] as const;
export type ExportFile = (typeof EXPORT_FILES)[number];
export type ExportRange = 'month' | 'year' | 'all' | 'custom';

const FILE_NAMES: Record<ExportFile, string> = {
  activity: 'activity-log.csv',
  goals: 'goals.csv',
  weekly: 'weekly-summary.csv',
  challenges: 'challenges.csv',
};

// ── CSV ──────────────────────────────────────────────────────────────────────

/**
 * One CSV cell. Text that a spreadsheet would run as a formula (starts with = + - @, tab or CR) is
 * prefixed with an apostrophe, since goal titles and notes are typed in by members.
 */
export function csvCell(value: unknown): string {
  if (value == null) return '';
  let text = String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** CSV text with a UTF-8 byte-order mark, so Excel reads names and notes correctly. */
export function toCsv(header: string[], rows: unknown[][]): string {
  const lines = [header, ...rows].map((r) => r.map(csvCell).join(','));
  return `﻿${lines.join('\r\n')}\r\n`;
}

// ── Date ranges ──────────────────────────────────────────────────────────────

export interface ResolvedExportRange {
  label: string;
  /** null = from the beginning */
  from: string | null;
  to: string;
}

const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

const monthLabel = (date: string, withYear: boolean) =>
  new Date(`${date}T00:00:00Z`).toLocaleString('en-US', {
    month: 'long',
    ...(withYear ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  });

/** "Month" is the last full month (exporting on Nov 1 gives October). */
export function resolveExportRange(
  range: ExportRange,
  today: string,
  custom?: { from?: unknown; to?: unknown },
): ResolvedExportRange | null {
  if (range === 'month') {
    const from = monthStart(today, 1);
    return { label: monthLabel(from, from.slice(0, 4) !== today.slice(0, 4)), from, to: monthEnd(from) };
  }
  if (range === 'year') return { label: 'This year', from: `${today.slice(0, 4)}-01-01`, to: today };
  if (range === 'all') return { label: 'All time', from: null, to: today };
  if (!isDate(custom?.from) || !isDate(custom?.to) || custom.from > custom.to) return null;
  return { label: `${custom.from} to ${custom.to}`, from: custom.from, to: custom.to };
}

// ── The four files ───────────────────────────────────────────────────────────

interface Window {
  groupId: string;
  from: string | null;
  to: string;
}

const FAR_PAST = '1900-01-01';

async function activityCsv({ groupId, from, to }: Window): Promise<string> {
  const { rows } = await pool.query(
    `SELECT pe.logged_for::text AS day, u.display_name AS member, g.title, c.name AS category,
            ROUND(pe.value, 2) AS value, g.unit, pe.note
     FROM progress_entries pe
     JOIN goals g ON g.id = pe.goal_id
     JOIN users u ON u.id = g.user_id
     LEFT JOIN categories c ON c.id = g.category_id
     WHERE u.group_id = $1 AND pe.logged_for BETWEEN $2 AND $3
     ORDER BY pe.logged_for, u.display_name, pe.created_at`,
    [groupId, from ?? FAR_PAST, to],
  );
  return toCsv(
    ['Date', 'Member', 'Goal', 'Type', 'Amount', 'Unit', 'Note'],
    rows.map((r) => [r.day, r.member, r.title, r.category, r.value, r.unit, r.note]),
  );
}

async function goalsCsv({ groupId, from, to }: Window): Promise<string> {
  const { rows } = await pool.query(
    `SELECT u.display_name AS member, g.period_key, g.title, c.name AS category, g.target_value, g.unit,
            g.frequency_type, g.goal_type, g.start_value, g.status, ${GOAL_DATE_COLUMNS}
     FROM goals g
     JOIN users u ON u.id = g.user_id
     LEFT JOIN categories c ON c.id = g.category_id
     WHERE u.group_id = $1 AND ${overlapsSql('$2', '$3')} AND NOT g.is_archived
     ORDER BY g.start_date, u.display_name, g.created_at`,
    [groupId, monthStart(from ?? FAR_PAST), monthEnd(to)],
  );
  return toCsv(
    ['Member', 'Month', 'Goal', 'Type', 'Target', 'Unit', 'Frequency', 'Tracked as', 'Start value', 'Status', 'Start date', 'End date'],
    rows.map((r) => [r.member, r.period_key, r.title, r.category, r.target_value, r.unit, r.frequency_type, r.goal_type, r.start_value, r.status, r.start_date, r.end_date]),
  );
}

/** Per member per week (Monday start): entries, days with a log, days closed out. */
async function weeklyCsv({ groupId, from, to }: Window): Promise<string> {
  const { rows } = await pool.query(
    `WITH logged AS (
       SELECT g.user_id, pe.logged_for AS day, 1 AS entries, 0 AS closed
       FROM progress_entries pe JOIN goals g ON g.id = pe.goal_id
       WHERE pe.logged_for BETWEEN $2 AND $3
       UNION ALL
       SELECT dc.user_id, dc.completed_date, 0, 1
       FROM daily_completions dc WHERE dc.completed_date BETWEEN $2 AND $3
     )
     SELECT date_trunc('week', l.day)::date::text AS week, u.display_name AS member,
            SUM(l.entries)::int AS entries,
            COUNT(DISTINCT l.day)::int AS days_logged,
            SUM(l.closed)::int AS days_closed
     FROM logged l JOIN users u ON u.id = l.user_id
     WHERE u.group_id = $1
     GROUP BY 1, 2
     ORDER BY 1, 2`,
    [groupId, from ?? FAR_PAST, to],
  );
  return toCsv(
    ['Week starting', 'Member', 'Entries', 'Days logged', 'Days closed out'],
    rows.map((r) => [r.week, r.member, r.entries, r.days_logged, r.days_closed]),
  );
}

async function challengesCsv({ groupId, from, to }: Window): Promise<string> {
  const { rows } = await pool.query(
    `SELECT gc.start_date::text AS start_date, gc.end_date::text AS end_date, gc.status,
            gc.gift_card_name, gc.gift_card_amount, creator.display_name AS created_by,
            winner.display_name AS winner,
            COALESCE((SELECT string_agg(
                        lc.leader_name || ' (' || to_char(lc.set_at AT TIME ZONE $4::text, 'YYYY-MM-DD') ||
                        COALESCE(' by ' || setter.display_name, '') || ')',
                        '; ' ORDER BY lc.set_at)
                      FROM challenge_leader_changes lc
                      LEFT JOIN users setter ON setter.id = lc.set_by
                      WHERE lc.challenge_id = gc.id), '') AS leader_changes
     FROM gift_card_challenges gc
     LEFT JOIN users creator ON creator.id = gc.created_by
     LEFT JOIN users winner ON winner.id = gc.winner_id
     WHERE gc.group_id = $1 AND gc.start_date <= $3 AND gc.end_date >= $2
     ORDER BY gc.start_date`,
    [groupId, from ?? FAR_PAST, to, config.timezone],
  );
  return toCsv(
    ['Start', 'End', 'Status', 'Gift card', 'Amount', 'Started by', 'Winner', 'Leader changes'],
    rows.map((r) => [r.start_date, r.end_date, r.status, r.gift_card_name, r.gift_card_amount, r.created_by, r.winner, r.leader_changes]),
  );
}

const BUILDERS: Record<ExportFile, (w: Window) => Promise<string>> = {
  activity: activityCsv,
  goals: goalsCsv,
  weekly: weeklyCsv,
  challenges: challengesCsv,
};

// ── Saved exports ────────────────────────────────────────────────────────────

export interface ExportRecord {
  id: string;
  files: ExportFile[];
  range_label: string;
  from_date: string | null;
  to_date: string;
  created_at: string;
  created_by_name: string | null;
}

const RECORD_COLUMNS = `e.id, e.files, e.range_label, e.from_date::text AS from_date, e.to_date::text AS to_date,
       e.created_at, u.display_name AS created_by_name`;

export async function listExports(groupId: string): Promise<ExportRecord[]> {
  const { rows } = await pool.query(
    `SELECT ${RECORD_COLUMNS} FROM group_exports e LEFT JOIN users u ON u.id = e.created_by
     WHERE e.group_id = $1 ORDER BY e.created_at DESC LIMIT 10`,
    [groupId],
  );
  return rows.map((r) => ({ ...r, created_at: new Date(r.created_at).toISOString() }));
}

/** Remembers what was exported; the files themselves are rebuilt on download. */
export async function createExport(
  groupId: string,
  adminId: string,
  files: ExportFile[],
  range: ResolvedExportRange,
): Promise<ExportRecord> {
  const { rows } = await pool.query(
    `WITH ins AS (
       INSERT INTO group_exports (group_id, created_by, files, range_label, from_date, to_date)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *
     )
     SELECT ${RECORD_COLUMNS} FROM ins e LEFT JOIN users u ON u.id = e.created_by`,
    [groupId, adminId, files, range.label, range.from, range.to],
  );
  return { ...rows[0], created_at: new Date(rows[0].created_at).toISOString() };
}

export interface ExportDownload {
  filename: string;
  contentType: string;
  body: Buffer;
}

/** One CSV for a single file, a zip of CSVs otherwise. Null when the export isn't in this group. */
export async function buildExportDownload(groupId: string, exportId: string): Promise<ExportDownload | null> {
  if (!isUuid(exportId)) return null;
  const { rows } = await pool.query(
    'SELECT files, range_label, from_date::text AS from_date, to_date::text AS to_date FROM group_exports WHERE id = $1 AND group_id = $2',
    [exportId, groupId],
  );
  if (rows.length === 0) return null;

  const window: Window = { groupId, from: rows[0].from_date, to: rows[0].to_date };
  const files: ExportFile[] = rows[0].files;
  const contents = await Promise.all(files.map((f) => BUILDERS[f](window)));
  const stem = `goals-${rows[0].range_label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;

  if (files.length === 1) {
    return { filename: FILE_NAMES[files[0]], contentType: 'text/csv; charset=utf-8', body: Buffer.from(contents[0], 'utf8') };
  }
  const entries: Record<string, Uint8Array> = {};
  files.forEach((f, i) => {
    entries[FILE_NAMES[f]] = strToU8(contents[i]);
  });
  return { filename: `${stem}.zip`, contentType: 'application/zip', body: Buffer.from(zipSync(entries)) };
}
