import { config } from '../config';

/*
 * "Today" and "this hour" on the group's wall clock (config.timezone), or on a member's own clock
 * when a time zone is passed (notifications use users.timezone). Logged dates
 * (progress_entries.logged_for, daily_completions.completed_date) are the member's local date, so
 * everything that compares against them must not fall back to UTC or to Postgres' session zone.
 */

const formatters = new Map<string, Intl.DateTimeFormat>();

function parts(now: Date, timeZone: string): Record<string, string> {
  let fmt = formatters.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    formatters.set(timeZone, fmt);
  }
  const out: Record<string, string> = {};
  for (const p of fmt.formatToParts(now)) out[p.type] = p.value;
  return out;
}

/** Today's date (YYYY-MM-DD) on the group's clock, or in `timeZone`. */
export function appToday(now: Date = new Date(), timeZone: string = config.timezone): string {
  const p = parts(now, timeZone);
  return `${p.year}-${p.month}-${p.day}`;
}

/** The current hour (0-23) on the group's clock, or in `timeZone`. */
export function appHour(now: Date = new Date(), timeZone: string = config.timezone): number {
  return Number(parts(now, timeZone).hour) % 24;
}

/** True for a time zone name the runtime knows (IANA, e.g. "Europe/London"). */
export function isValidTimeZone(timeZone: string): boolean {
  if (!timeZone || timeZone.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

const QUARTER_HOUR = 15 * 60_000;

/**
 * The next instant after `now` when the clock in `timeZone` reads `hour`:00 (e.g. when quiet
 * hours end). Steps in quarter hours so :30 and :45 offsets and daylight saving changes just work.
 */
export function nextLocalHour(now: Date, timeZone: string, hour: number): Date {
  let t = Math.floor(now.getTime() / QUARTER_HOUR) * QUARTER_HOUR + QUARTER_HOUR;
  for (let i = 0; i < 4 * 26; i++, t += QUARTER_HOUR) {
    const p = parts(new Date(t), timeZone);
    if (Number(p.hour) % 24 === hour && p.minute === '00') return new Date(t);
  }
  throw new Error(`no ${hour}:00 in ${timeZone} within a day`);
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
