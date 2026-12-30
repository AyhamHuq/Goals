import { addDays, format, parseISO } from 'date-fns';
import type { Season } from '../types';
import { dayOfGoal, goalLength } from './goalPlan';

/* Naming and picking seasons, and working out when Ramadan is. */

/** "Ramadan 2027" without its year. */
export const seasonBaseName = (name: string): string => name.replace(/\s+\d{4}$/, '');

/** A season whose days the moon decides. */
export const followsTheMoon = (name: string): boolean => /ramadan|eid|hajj/i.test(name);

/** The name without the year, when no other season in `all` would then read the same. */
export function seasonShortName(season: Pick<Season, 'id' | 'name'>, all: Pick<Season, 'id' | 'name'>[]): string {
  const base = seasonBaseName(season.name);
  const shared = all.some((s) => s.id !== season.id && seasonBaseName(s.name).toLowerCase() === base.toLowerCase());
  return shared ? season.name : base;
}

const soonestFirst = <T extends Season>(seasons: T[]): T[] =>
  [...seasons].sort((a, b) => a.start_date.localeCompare(b.start_date) || a.end_date.localeCompare(b.end_date));

export function runningSeason<T extends Season>(seasons: T[], day: string): T | null {
  return soonestFirst(seasons).find((s) => s.start_date <= day && s.end_date >= day) ?? null;
}

const MAX_OFFERED = 3;

/** The seasons a new goal can be put on: running or still to come, soonest first. */
export function comingSeasons<T extends Season>(seasons: T[], today: string): T[] {
  return soonestFirst(seasons.filter((s) => s.end_date >= today)).slice(0, MAX_OFFERED);
}

/** Where `day` is in the season: "day 3 of 29". */
export function seasonDay(season: Pick<Season, 'start_date' | 'end_date'>, day: string): { day: number; length: number } {
  return { day: dayOfGoal(season, day), length: goalLength(season) };
}

export type SeasonDates = Pick<Season, 'name' | 'start_date' | 'end_date'>;

const CALENDAR = 'islamic-umalqura';

/** The month of the Islamic year on `day`, or null when the browser lacks the calendar. */
function islamicMonthReader(): ((day: Date) => number) | null {
  const formatter = new Intl.DateTimeFormat(`en-u-ca-${CALENDAR}`, { month: 'numeric', timeZone: 'UTC' });
  if (formatter.resolvedOptions().calendar !== CALENDAR) return null;
  return (day) => Number.parseInt(formatter.format(day), 10);
}

/** Ramadan is the ninth month; far enough ahead to always find the next two. */
const RAMADAN = 9;
const LOOK_AHEAD_DAYS = 800;

/**
 * The next two Ramadans that have not ended by `today`, by the Umm al-Qura calendar, each named
 * for the year it ends in (two can start in the same year: January and December 2030). Empty when
 * the browser cannot work it out.
 */
export function upcomingRamadans(today: string): SeasonDates[] {
  const monthOf = islamicMonthReader();
  if (!monthOf) return [];
  const found: SeasonDates[] = [];
  let start: string | null = null;
  let last = '';
  // From before `today`, so a Ramadan under way keeps its first day
  let date = addDays(parseISO(today), -31);
  for (let i = 0; i < LOOK_AHEAD_DAYS && found.length < 2; i++, date = addDays(date, 1)) {
    const day = format(date, 'yyyy-MM-dd');
    if (monthOf(new Date(`${day}T12:00:00Z`)) === RAMADAN) {
      start ??= day;
      last = day;
    } else if (start) {
      if (last >= today) found.push({ name: `Ramadan ${last.slice(0, 4)}`, start_date: start, end_date: last });
      start = null;
    }
  }
  return found;
}

/** The next Ramadan the group has no season for, by name or as a Ramadan over the same days. */
export function suggestedRamadan(today: string, seasons: SeasonDates[]): SeasonDates | null {
  const added = (r: SeasonDates) =>
    seasons.some(
      (s) =>
        s.name.toLowerCase() === r.name.toLowerCase() ||
        (/ramadan/i.test(s.name) && s.start_date <= r.end_date && s.end_date >= r.start_date),
    );
  return upcomingRamadans(today).find((r) => !added(r)) ?? null;
}
