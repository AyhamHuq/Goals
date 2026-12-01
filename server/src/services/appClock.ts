import { config } from '../config';

/*
 * "Today" and "this hour" on the group's wall clock (config.timezone). Logged dates
 * (progress_entries.logged_for, daily_completions.completed_date) are the member's local date, so
 * everything that compares against them must not fall back to UTC or to Postgres' session zone.
 */

function parts(now: Date): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of new Intl.DateTimeFormat('en-CA', {
    timeZone: config.timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now)) {
    out[p.type] = p.value;
  }
  return out;
}

/** Today's date (YYYY-MM-DD) on the group's clock. */
export function appToday(now: Date = new Date()): string {
  const p = parts(now);
  return `${p.year}-${p.month}-${p.day}`;
}

/** The current hour (0-23) on the group's clock. */
export function appHour(now: Date = new Date()): number {
  return Number(parts(now).hour) % 24;
}

const toUtc = (d: string): Date => new Date(`${d}T00:00:00Z`);
const toStr = (d: Date): string => d.toISOString().slice(0, 10);

export function addDays(date: string, days: number): string {
  const d = toUtc(date);
  d.setUTCDate(d.getUTCDate() + days);
  return toStr(d);
}

/** Whole days from a to b (b - a). */
export function daysBetween(a: string, b: string): number {
  return Math.round((toUtc(b).getTime() - toUtc(a).getTime()) / 86_400_000);
}

/** First day of the month containing `date`, optionally `back` months earlier. */
export function monthStart(date: string, back = 0): string {
  const d = toUtc(date);
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - back);
  return toStr(d);
}

/** Last day of the month containing `date`. */
export function monthEnd(date: string): string {
  const d = toUtc(monthStart(date));
  d.setUTCMonth(d.getUTCMonth() + 1);
  d.setUTCDate(0);
  return toStr(d);
}
