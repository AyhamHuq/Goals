import { getDaysInMonth, parseISO } from 'date-fns';
import { useHistoryDetail } from './useHistory';
import { useDayCompletions } from './useDailyCompletions';

/** First and last day (YYYY-MM-DD) and length of a YYYY-MM month. */
export function monthBounds(periodKey: string) {
  const days = getDaysInMonth(parseISO(`${periodKey}-01`));
  return { from: `${periodKey}-01`, to: `${periodKey}-${String(days).padStart(2, '0')}`, days };
}

/** Summary numbers for a finished month: goals completed, average progress, days closed out. */
export function useMonthSummary(userId: string | undefined, periodKey: string) {
  const { from, to, days } = monthBounds(periodKey);
  const detail = useHistoryDetail(userId, periodKey);
  const completions = useDayCompletions(userId, from, to);
  const goals = detail.data?.goals ?? [];
  const completed = goals.filter((g) => g.percentage >= 100).length;
  const avg = goals.length ? Math.round(goals.reduce((s, g) => s + Math.min(g.percentage, 100), 0) / goals.length) : 0;
  return {
    detail,
    goals,
    completed,
    avg,
    closedDays: completions.data ?? [],
    days,
    loading: detail.isLoading,
  };
}
