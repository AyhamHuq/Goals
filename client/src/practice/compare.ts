import type { GroupCompareMember, GroupCompareResponse, Season } from '../types';
import { phaseOn } from '../utils/goalPlan';
import { Refusal, approvedUnits, daysBetween, entriesOf, monthDays, round2 } from './data';
import type { GoalRow, PracticeData } from './data';
import { toMainUnit } from './readingChain';

/** One goal's amount or latest reading on one day, in the type's main unit. */
interface GoalDay {
  goal: GoalRow;
  day: string;
  value: number;
  /** Where its latest entry comes in the order things were logged */
  order: number;
}

/**
 * The family race, as compareService.ts works it out: everyone's amounts in one goal type, day by
 * day, over a month or a season. A reading goal counts its moves the way it was headed that day.
 */
export function compareGroup(data: PracticeData, typeId: string, over: string | Season, viewed: string): GroupCompareResponse {
  const type = data.types.find((t) => t.id === typeId && t.status === 'approved');
  if (!type) throw new Refusal(404, 'Category not found');
  const units = approvedUnits(type);
  const reading = type.goal_type === 'measurement';
  const season = typeof over === 'string' ? null : over;
  const { first: start, last: lastDay } =
    typeof over === 'string' ? monthDays(over) : { first: over.start_date, last: over.end_date };
  const end = viewed < lastDay ? viewed : lastDay;
  const days = Math.max(daysBetween(start, end) + 1, 0);

  const inWindow = (g: GoalRow) => entriesOf(data, g.id).filter((e) => e.logged_for >= start && e.logged_for <= end);
  const goals = data.members.flatMap((m) =>
    data.goals.filter(
      (g) =>
        g.user_id === m.id &&
        g.category_id === typeId &&
        g.status === 'active' &&
        // A season also counts entries on goals whose dates have since moved off it
        ((g.start_date <= lastDay && g.end_date >= start) || (season && inWindow(g).length > 0)),
    ),
  );

  const people = new Map<string, GroupCompareMember>();
  const unconverted: GroupCompareResponse['unconverted'] = [];
  /** The last reading seen: per goal, or over a season per person, whose readings are one series */
  const latest = new Map<string, number>();
  const carriedOn = new Map<string, string>();
  const seriesOf = (g: GoalRow) => (season ? g.user_id : g.id);
  const steps: GoalDay[] = [];

  for (const goal of goals) {
    const { id, display_name, avatar_color } = data.members.find((m) => m.id === goal.user_id)!;
    const user = { id, display_name, avatar_color };
    const rate = toMainUnit(1, goal.unit, units);
    if (rate === null) {
      unconverted.push({ user, unit: goal.unit });
      continue;
    }
    const person = people.get(id) ?? { user, goal_count: 0, daily: new Array<number>(days).fill(0), total: 0 };
    people.set(id, { ...person, goal_count: person.goal_count + 1 });

    const series = seriesOf(goal);
    const carried = entriesOf(data, goal.id).filter((e) => e.logged_for < start).pop();
    if (carried && goal.end_date >= start && carried.logged_for > (carriedOn.get(series) ?? '')) {
      carriedOn.set(series, carried.logged_for);
      latest.set(series, carried.value * rate);
    }
    const byDay = new Map<string, GoalDay>();
    for (const e of inWindow(goal)) {
      const sum = reading ? 0 : (byDay.get(e.logged_for)?.value ?? 0);
      byDay.set(e.logged_for, { goal, day: e.logged_for, value: sum + e.value * rate, order: data.entries.indexOf(e) });
    }
    steps.push(...byDay.values());
  }

  steps.sort((a, b) => a.day.localeCompare(b.day) || a.order - b.order);
  for (const { goal, day, value } of steps) {
    let amount = value;
    if (reading) {
      if (goal.start_value === null) continue;
      const previous = latest.get(seriesOf(goal)) ?? toMainUnit(goal.start_value, goal.unit, units)!;
      amount = (value - previous) * phaseOn(goal, day)!.direction;
      latest.set(seriesOf(goal), value);
    }
    people.get(goal.user_id)!.daily[daysBetween(start, day)] += amount;
  }

  const members = [...people.values()].map((p) => {
    let total = 0;
    const daily = p.daily.map((amount) => {
      const before = total;
      total += amount;
      // The change between shown totals, so small conversions build up instead of rounding away
      return reading ? round2(round2(total) - round2(before)) : round2(amount);
    });
    return { ...p, daily, total: round2(total) };
  });

  return {
    category: { id: type.id, name: type.name, units },
    period_key: typeof over === 'string' ? over : null,
    season: season && { id: season.id, name: season.name },
    start_date: start,
    end_date: days === 0 ? start : end,
    days,
    // Stable, so people level with each other stay in the family's order
    members: members.sort((a, b) => b.total - a.total),
    unconverted,
  };
}
