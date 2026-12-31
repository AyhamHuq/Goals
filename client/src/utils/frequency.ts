import { GoalWithProgress } from '../types';
import { isMonthGoal, planTotal } from './goalPlan';
import { formatShortDate } from './dates';
import { amountText } from './units';

export function getFrequencyLabel(
  frequencyType: string,
  targetValue: number,
  unit: string
): string {
  switch (frequencyType) {
    case 'total':
      return `${targetValue} ${unit} total`;
    case 'daily':
      return `${targetValue} ${unit}/day`;
    case 'weekly':
      return `${targetValue} ${unit}/week`;
    default:
      return `${targetValue} ${unit}`;
  }
}

export function formatPercentage(value: number): string {
  const capped = Math.min(Math.round(value), 100);
  return `${capped}%`;
}

// ── Monthly normalisation ─────────────────────────────────────────────────────

// Approximate constants used for display-only normalisation.
// Exact values vary by month; approximations are fine for a "~X/month" label.
const APPROX_DAYS = 30;
const APPROX_WEEKS = Math.ceil(APPROX_DAYS / 7); // 5

/** Raw monthly total in the goal's stored unit (no unit conversion). */
export function getMonthlyTotal(frequencyType: string, targetValue: number): number {
  switch (frequencyType) {
    case 'daily':  return targetValue * APPROX_DAYS;
    case 'weekly': return targetValue * APPROX_WEEKS;
    default:       return targetValue; // 'total' — already a monthly amount
  }
}

/**
 * Convert minutes → hours when the monthly total reaches ≥ 60 minutes.
 * Returns the value unchanged for any other unit.
 */
function scaleMinutesToHours(
  value: number,
  unit: string,
): { value: number; unit: string } {
  const lower = unit.toLowerCase();
  if ((lower === 'minutes' || lower === 'mins') && value >= 60) {
    return { value: Math.round(value / 6) / 10, unit: 'hours' };
  }
  return { value, unit };
}

/** Format a display number: integer when whole, 1 decimal otherwise. */
export function fmtValue(n: number): string {
  if (n === Math.floor(n)) return String(n);
  return n.toFixed(1);
}

/** A planned amount as shown: whole from 10 up ("207", not "206.7"), one decimal below. */
export function fmtPlanned(n: number): string {
  return fmtValue(n >= 10 ? Math.round(n) : Math.round(n * 10) / 10);
}

export interface MonthlyDisplay {
  /** The whole target (a month's for a one-month goal), possibly scaled (minutes → hours). */
  target: number;
  /** Current value in the same (possibly scaled) unit. */
  current: number;
  /** Pace-expected value in the same unit, or null. */
  expected: number | null;
  /** Display unit after any scaling. */
  unit: string;
  /** True for daily/weekly goals (show "~" prefix in labels). */
  isApprox: boolean;
}

/** Weeks over custom dates are fractions: "~324 miles", not "~323.6". */
const wholeFrom10 = (n: number) => (n >= 10 ? Math.round(n) : Math.round(n * 100) / 100);

/**
 * The figures of a goal in its own unit, for a "single point of comparison": daily/weekly goals as
 * a monthly total, or as the whole total over their own dates when the goal is not exactly one
 * month. Measurement goals pass through unchanged.
 */
export function ownFigures(goal: GoalWithProgress): MonthlyDisplay {
  const { current_value: current, expected_value: expected, unit } = goal;
  if (goal.goal_type === 'measurement') return { target: goal.target_value, current, expected, unit, isApprox: false };

  const oneMonth = isMonthGoal(goal);
  const total = oneMonth ? getMonthlyTotal(goal.frequency_type, goal.target_value) : planTotal(goal);
  const isApprox = goal.frequency_type !== 'total';
  return { target: isApprox && !oneMonth ? wholeFrom10(total) : Math.round(total * 100) / 100, current, expected, unit, isApprox };
}

/** ownFigures, with minutes as hours when the total is an hour or more. Any other unit stays as it is. */
export function getMonthlyDisplay(goal: GoalWithProgress): MonthlyDisplay {
  const own = ownFigures(goal);
  if (goal.goal_type === 'measurement') return own;
  const { value, unit } = scaleMinutesToHours(own.target, own.unit);
  if (unit === own.unit) return own;
  // Current and expected by the same factor
  const scale = value / own.target;
  return {
    ...own,
    target: own.isApprox && !isMonthGoal(goal) ? wholeFrom10(value) : value,
    current: own.current * scale,
    expected: own.expected !== null ? own.expected * scale : null,
    unit,
  };
}

/**
 * Short heading label for a goal without a title.
 * Examples: "~100 lectures/month", "600 pages by Mar 31", "10 pages a day until Mar 9",
 * "Target: 150 lbs"
 */
export function getMonthlyLabel(goal: GoalWithProgress): string {
  const oneMonth = isMonthGoal(goal);
  const by = oneMonth ? '' : ` by ${formatShortDate(goal.end_date)}`;
  if (goal.goal_type === 'measurement') {
    return `Target: ${goal.target_value} ${goal.unit}${by}`;
  }
  if (!oneMonth && goal.frequency_type !== 'total') {
    const per = goal.frequency_type === 'daily' ? 'a day' : 'a week';
    return `${amountText(goal.target_value, goal.unit)} ${per} until ${formatShortDate(goal.end_date)}`;
  }
  const { target, unit, isApprox } = getMonthlyDisplay(goal);
  return `${isApprox ? '~' : ''}${fmtValue(target)} ${unit}${oneMonth ? '/month' : by}`;
}
