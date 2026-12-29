import { useEffect, useState } from 'react';
import type { GoalWithProgress, PersonalDashboardResponse } from '../types';
import { isActive } from '../utils/goalStatus';
import { newMonthKey, readDismissal, welcomeBackKey, writeDismissal } from '../utils/dismissals';
import { isLapsed, isRunning } from '../utils/welcomeBack';
import { isCarryable } from '../utils/goalMonth';
import { inNewMonthWindow, previousPeriodKey } from '../utils/newMonth';
import { useHistoryDetail } from './useHistory';

/*
 * The two screens that can come before Today. Neither ever blocks the app: each is dismissible,
 * is skipped while a notification deep link or a goal is open, and only shows for the signed-in
 * member's own Today (never someone else's profile).
 */

interface TodayContext {
  /** The signed-in member */
  meId: string | undefined;
  /** Whose dashboard `data` is */
  viewedUserId: string | undefined;
  data: PersonalDashboardResponse | undefined;
  /** The day on screen, YYYY-MM-DD */
  day: string;
  /** The day on screen is today (in the current month) */
  viewingToday: boolean;
  /** A deep link (?log=) or an open goal is the point of the visit */
  suppressed: boolean;
}

const isMine = (c: TodayContext) =>
  !!c.meId && c.meId === c.viewedUserId && c.viewingToday && !c.suppressed && !!c.data;

/**
 * Welcome back: 3 or more days since the last log, a running goal with at least a day left, and
 * not dismissed for this lapse (the dismissal is keyed by the last log date).
 */
export function useWelcomeBack(c: TodayContext) {
  const [dismissedFor, setDismissedFor] = useState<string | null>(() =>
    c.meId ? readDismissal(welcomeBackKey(c.meId)) : null,
  );
  const last = c.data?.last_logged_on ?? null;

  const show =
    isMine(c) &&
    c.data!.period_key === c.day.slice(0, 7) &&
    isLapsed(last, c.day) &&
    c.data!.goals.some((g) => isRunning(g, c.day) && g.end_date > c.day) &&
    dismissedFor !== last;

  const dismiss = () => {
    if (!c.meId || !last) return;
    setDismissedFor(last);
    writeDismissal(welcomeBackKey(c.meId), last);
  };

  return { show, dismiss };
}

/**
 * New month: day 1 to 7, the month has no one-month goals for the member yet, last month had
 * some, and it was not dismissed for this month. Longer and season goals play no part. Once it
 * has shown it stays until it is dismissed or done, so adding a first goal from the screen does
 * not make the rest of the carry-over disappear (goals of a type that already has one this month
 * are left out of the list).
 */
export function useNewMonth(c: TodayContext) {
  const periodKey = c.day.slice(0, 7);
  const [dismissedFor, setDismissedFor] = useState<string | null>(() =>
    c.meId ? readDismissal(newMonthKey(c.meId)) : null,
  );
  const [latched, setLatched] = useState(false);

  const possible = isMine(c) && c.data!.period_key === periodKey && inNewMonthWindow(c.day) && dismissedFor !== periodKey;
  const noGoalsYet = possible && !c.data!.goals.some(isCarryable);

  useEffect(() => {
    if (noGoalsYet) setLatched(true);
  }, [noGoalsYet]);

  const wanted = possible && (noGoalsYet || latched);
  const lastMonth = useHistoryDetail(wanted ? c.meId : undefined, wanted ? previousPeriodKey(periodKey) : undefined);

  const lastMonthGoals: GoalWithProgress[] = wanted ? (lastMonth.data?.goals ?? []).filter((g) => isActive(g) && isCarryable(g)) : [];
  const haveType = new Set((c.data?.goals ?? []).filter(isCarryable).map((g) => g.category_id));
  const candidates = lastMonthGoals.filter((g) => g.category_id !== null && !haveType.has(g.category_id));

  const dismiss = () => {
    if (!c.meId) return;
    setDismissedFor(periodKey);
    writeDismissal(newMonthKey(c.meId), periodKey);
  };

  return {
    show: wanted && !lastMonth.isLoading && candidates.length > 0,
    /** Still finding out whether there is a last month to carry over */
    loading: wanted && lastMonth.isLoading,
    periodKey,
    lastMonthGoals,
    candidates,
    dismiss,
  };
}
