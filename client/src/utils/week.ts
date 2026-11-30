import { addDays, endOfMonth, format, getDay, parseISO, startOfWeek } from 'date-fns';

export interface WeekDay {
  /** YYYY-MM-DD */
  date: string;
  /** Single-letter weekday, S M T W T F S */
  letter: string;
  /** Day of the month */
  num: number;
  /** e.g. "Tuesday, November 17" */
  label: string;
  isSelected: boolean;
  isToday: boolean;
  isFuture: boolean;
}

/** The Sunday-to-Saturday week that contains selectedDay. Both arguments are YYYY-MM-DD. */
export function weekDays(selectedDay: string, today: string): WeekDay[] {
  const sunday = startOfWeek(parseISO(selectedDay), { weekStartsOn: 0 });
  return Array.from({ length: 7 }, (_, i) => {
    const d = addDays(sunday, i);
    const date = format(d, 'yyyy-MM-dd');
    return {
      date,
      letter: format(d, 'EEEEE'),
      num: d.getDate(),
      label: format(d, 'EEEE, MMMM d'),
      isSelected: date === selectedDay,
      isToday: date === today,
      isFuture: date > today,
    };
  });
}

/**
 * A month laid out for a Sunday-first calendar grid: leading nulls up to the weekday of the 1st,
 * then every day as YYYY-MM-DD. periodKey is YYYY-MM.
 */
export function monthGrid(periodKey: string): (string | null)[] {
  const first = parseISO(`${periodKey}-01`);
  const last = endOfMonth(first).getDate();
  const cells: (string | null)[] = Array.from({ length: getDay(first) }, () => null);
  for (let day = 1; day <= last; day++) {
    cells.push(`${periodKey}-${String(day).padStart(2, '0')}`);
  }
  return cells;
}
