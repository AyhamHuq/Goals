import { getDaysInMonth, parseISO } from 'date-fns';
import { useHistoryDetail } from './useHistory';
import { useDayCompletions } from './useDailyCompletions';
import { monthStats } from '../utils/goalMonth';

/** First and last day (YYYY-MM-DD) and length of a YYYY-MM month. */
export function monthBounds(periodKey: string) {
  const days = getDaysInMonth(parseISO(`${periodKey}-01`));
  return { from: `${periodKey}-01`, to: `${periodKey}-${String(days).padStart(2, '0')}`, days };
}

/**
 * Summary numbers for a finished month: goals completed (of those with something planned in it),
 * average progress, days closed out.
 */
export function useMonthSummary(userId: string | undefined, periodKey: string) {
  const { from, to, days } = monthBounds(periodKey);
  const detail = useHistoryDetail(userId, periodKey);
  const completions = useDayCompletions(userId, from, to);
  const goals = detail.data?.goals ?? [];
  const { total, completed, avg } = monthStats(goals);
  return {
    detail,
    goals,
    total,
    completed,
    avg,
    closedDays: completions.data ?? [],
    days,
    loading: detail.isLoading,
  };
}
