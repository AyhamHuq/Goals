import { usePeriodContext } from '../context/PeriodContext';
import { localToday } from '../utils/goalMonth';

/**
 * The day on screen for views of what has happened. Today can look ahead; the Family views stay on
 * today then, or everyone would read as behind on days nobody has had yet.
 */
export function useSoFarPeriod(): { selectedDay: string; periodKey: string; isToday: boolean } {
  const { selectedDay, periodKey, isToday, isFuture } = usePeriodContext();
  if (!isFuture) return { selectedDay, periodKey, isToday };
  const today = localToday();
  return { selectedDay: today, periodKey: today.slice(0, 7), isToday: true };
}
