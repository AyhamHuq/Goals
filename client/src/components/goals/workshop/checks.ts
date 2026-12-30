import type { RecentPace } from '../../../api/goals';
import type { FrequencyType, Goal } from '../../../types';
import { goalLength } from '../../../utils/goalPlan';
import { unitFor } from '../../../utils/units';
import { formatShortDate } from '../../../utils/dates';
import { datesLabel } from './draft';

/* What the workshop says about the goal being made. None of it blocks. */

const round1 = (n: number) => Math.round(n * 10) / 10;

export interface PaceCheck {
  /** 'over': the goal needs more a day than I have been doing */
  tone: 'ok' | 'over';
  text: string;
}

/** My recent daily average next to what this target needs a day, both in the chosen unit. */
export function paceCheck({
  average,
  frequency,
  target,
  unit,
  toBase,
  start,
  end,
}: {
  average: RecentPace | undefined;
  frequency: FrequencyType;
  target: number | null;
  unit: string;
  /** The chosen unit in main units; null when it has no rate */
  toBase: number | null;
  start: string;
  end: string;
}): PaceCheck | null {
  if (average?.per_day == null || !toBase || target === null) return null;
  const perDay = { total: target / goalLength({ start_date: start, end_date: end }), daily: target, weekly: target / 7 };
  const needed = round1(perDay[frequency]);
  const done = round1(average.per_day / toBase);
  if (needed <= 0 || done <= 0) return null;
  const since = average.days === 28 ? 'the last 4 weeks' : `the last ${average.days} days`;
  return needed <= done
    ? { tone: 'ok', text: `You've averaged ${done} ${unitFor(done, unit)} a day over ${since}. This needs ${needed}.` }
    : { tone: 'over', text: `This needs ${needed} ${unitFor(needed, unit)} a day. You've averaged ${done} over ${since}.` };
}

/** How fast a latest-reading goal has to move. Says nothing about whether that is sensible. */
export function readingRate({
  from,
  to,
  unit,
  start,
  end,
}: {
  from: number | null;
  to: number | null;
  unit: string;
  start: string;
  end: string;
}): string | null {
  if (from === null || to === null) return null;
  const weekly = round1((Math.abs(to - from) / goalLength({ start_date: start, end_date: end })) * 7);
  return weekly > 0 ? `About ${weekly} ${unitFor(weekly, unit)} a week.` : null;
}

/** A note when I already have a goal of this type in the chosen dates: logging goes goal by goal. */
export function overlapNote({
  goals,
  categoryId,
  typeName,
  start,
  end,
  today,
  excludeId,
}: {
  goals: Goal[];
  categoryId: string;
  typeName: string;
  start: string;
  end: string;
  today: string;
  excludeId?: string;
}): string | null {
  const other = goals.find(
    (g) =>
      g.category_id === categoryId &&
      g.id !== excludeId &&
      g.status !== 'rejected' &&
      !g.is_archived &&
      g.start_date.slice(0, 10) <= end &&
      g.end_date.slice(0, 10) >= start,
  );
  if (!other) return null;
  const from = other.start_date.slice(0, 10);
  const until = other.end_date.slice(0, 10);
  const when =
    from <= today && until >= today
      ? `running until ${formatShortDate(until)}`
      : `from ${datesLabel(from, until)}`;
  return `You already have a ${typeName} goal ${when}. A log counts toward one goal, so you'd pick which one each time.`;
}
