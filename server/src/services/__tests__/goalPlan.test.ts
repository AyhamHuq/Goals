import { getDaysInMonth, differenceInDays, parseISO } from 'date-fns';
import {
  GoalSchedule, PlanGoal, dayOfGoal, goalLength, isMonthGoal, isRestDay, monthProgress, monthShare,
  nextWorkDay, paceOf, phaseOn, planCurve, planTotal, plannedBy, plannedOn, progressOf,
} from '../goalPlan';

const STEADY: GoalSchedule = { front_load: 0, weekdays: null, month_amounts: null, days_off: [], phases: [] };

const goal = (over: Partial<PlanGoal> = {}): PlanGoal => ({
  start_date: '2027-01-01',
  end_date: '2027-03-31',
  frequency_type: 'total',
  goal_type: 'accumulation',
  target_value: 600,
  start_value: null,
  schedule: null,
  ...over,
});
const planned = (g: PlanGoal, day: string) => Math.round(plannedBy(g, day)! * 10) / 10;
const months = (g: PlanGoal, ...keys: string[]) => keys.map((m) => Math.round(monthShare(g, m)!.planned));

// ── Monthly goals must keep their numbers ──────────────────────────────────

/** calcProgress as it was before goals had dates: the reference for one-month goals. */
function legacyCalcProgress(
  frequencyType: PlanGoal['frequency_type'], currentValue: number, targetValue: number,
  periodKey: string, ref: Date, goalType: PlanGoal['goal_type'], startValue?: number,
) {
  const monthStart = parseISO(`${periodKey}-01`);
  const daysInMonth = getDaysInMonth(monthStart);
  const monthEnd = new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 0);
  const clampedRef = ref < monthStart ? monthStart : ref > monthEnd ? monthEnd : ref;
  const daysElapsed = differenceInDays(clampedRef, monthStart) + 1;
  const round = (n: number) => Math.round(n * 100) / 100;
  if (goalType === 'measurement') {
    if (startValue === undefined) return { percentage: 0, expected: null, onTrack: null };
    const span = Math.abs(startValue - targetValue);
    if (span === 0) return { percentage: 0, expected: null, onTrack: null };
    const expected = startValue + (targetValue - startValue) * (daysElapsed / daysInMonth);
    return {
      percentage: (Math.abs(startValue - currentValue) / span) * 100,
      // Kept to two decimals until readings could be logged as changes in a finer unit
      expected: Math.round(expected * 1e4) / 1e4,
      onTrack: targetValue < startValue ? currentValue <= expected : currentValue >= expected,
    };
  }
  if (frequencyType === 'total') {
    const expected = targetValue * (daysElapsed / daysInMonth);
    return { percentage: (currentValue / targetValue) * 100, expected: round(expected), onTrack: currentValue >= expected };
  }
  const total = frequencyType === 'daily' ? targetValue * daysInMonth : targetValue * Math.ceil(daysInMonth / 7);
  const expected = frequencyType === 'daily' ? targetValue * daysElapsed : targetValue * (daysElapsed / 7);
  return { percentage: (currentValue / total) * 100, expected, onTrack: currentValue >= expected };
}

describe('one-month goals', () => {
  const kinds: { name: string; over: Partial<PlanGoal>; currents: number[] }[] = [
    { name: 'total', over: { frequency_type: 'total', target_value: 37.5 }, currents: [0, 11, 20, 40] },
    { name: 'daily', over: { frequency_type: 'daily', target_value: 2.5 }, currents: [0, 25, 40, 90] },
    { name: 'weekly', over: { frequency_type: 'weekly', target_value: 5 }, currents: [0, 7, 15, 30] },
    { name: 'losing', over: { goal_type: 'measurement', start_value: 158, target_value: 150 }, currents: [158, 155.2, 150, 149] },
    { name: 'gaining', over: { goal_type: 'measurement', start_value: 20, target_value: 31 }, currents: [20, 24, 31, 33] },
    { name: 'no start reading', over: { goal_type: 'measurement', start_value: null, target_value: 31 }, currents: [20] },
    { name: 'start equals target', over: { goal_type: 'measurement', start_value: 31, target_value: 31 }, currents: [31] },
  ];

  it.each(kinds)('$name: the same numbers as before on every day of 2026 and 2027', ({ over, currents }) => {
    for (let year = 2026; year <= 2027; year++) {
      for (let m = 1; m <= 12; m++) {
        const month = `${year}-${String(m).padStart(2, '0')}`;
        const days = getDaysInMonth(parseISO(`${month}-01`));
        const g = goal({ ...over, start_date: `${month}-01`, end_date: `${month}-${days}` });
        for (let d = 1; d <= days; d++) {
          const day = `${month}-${String(d).padStart(2, '0')}`;
          for (const current of currents) {
            const was = legacyCalcProgress(
              g.frequency_type, current, g.target_value, month, parseISO(day), g.goal_type, g.start_value ?? undefined,
            );
            expect({ day, current, ...paceOf(g, current, day) }).toEqual({ day, current, ...was });
          }
        }
      }
    }
  });

  it('the one difference: a reading that moved the wrong way is no progress', () => {
    const g = goal({ goal_type: 'measurement', start_value: 158, target_value: 150, end_date: '2027-01-31' });
    expect(paceOf(g, 160, '2027-01-10')).toMatchObject({ percentage: 0, onTrack: false });
  });

  it('counts days outside the month as its first or last day', () => {
    const g = goal({ target_value: 31, end_date: '2027-01-31' });
    expect(paceOf(g, 0, '2026-12-20').expected).toBe(1);
    expect(paceOf(g, 0, '2027-02-20').expected).toBe(31);
  });

  it('knows a one-month goal from other dates', () => {
    expect(isMonthGoal({ start_date: '2028-02-01', end_date: '2028-02-29' })).toBe(true);
    expect(isMonthGoal({ start_date: '2028-02-01', end_date: '2028-02-28' })).toBe(false);
    expect(isMonthGoal({ start_date: '2027-01-02', end_date: '2027-01-31' })).toBe(false);
    expect(isMonthGoal({ start_date: '2027-01-01', end_date: '2027-02-28' })).toBe(false);
  });
});

// ── Longer goals ────────────────────────────────────────────────────────────

describe('goals with their own dates', () => {
  it('spreads a steady goal over its days', () => {
    const g = goal();
    expect(goalLength(g)).toBe(90);
    expect(dayOfGoal(g, '2027-02-10')).toBe(41);
    expect(dayOfGoal(g, '2027-05-01')).toBe(90);
    expect(months(g, '2027-01', '2027-02', '2027-03')).toEqual([207, 187, 207]);
    expect(monthShare(g, '2027-04')).toBeNull();
    expect(planned(g, '2026-12-31')).toBe(0);
    expect(planned(g, '2027-03-31')).toBe(600);
  });

  it('counts exact weeks for a weekly goal', () => {
    const g = goal({ frequency_type: 'weekly', target_value: 10, end_date: '2027-02-15' }); // 46 days
    expect(planTotal(g)).toBeCloseTo((10 * 46) / 7);
    expect(paceOf(g, (10 * 46) / 7, '2027-02-15')).toMatchObject({ onTrack: true });
    expect(progressOf(g, (10 * 46) / 7, '2027-02-15')).toBeCloseTo(100);
  });

  it('works for a one-day goal and across a leap day', () => {
    const one = goal({ start_date: '2027-01-05', end_date: '2027-01-05', target_value: 3 });
    expect(paceOf(one, 0, '2027-01-05')).toEqual({ percentage: 0, expected: 3, onTrack: false });
    expect(goalLength({ start_date: '2028-02-28', end_date: '2028-03-01' })).toBe(3);
  });
});

describe('the slider', () => {
  it.each([
    [0, [207, 187, 207]],
    [0.5, [274, 187, 139]],
    [1, [342, 187, 71]],
  ])('front_load %s', (front_load, expected) => {
    const g = goal({ schedule: { ...STEADY, front_load } });
    expect(months(g, '2027-01', '2027-02', '2027-03')).toEqual(expected);
    expect(planned(g, '2027-03-31')).toBe(600);
  });

  it('gives today its own amount', () => {
    const g = goal({ schedule: { ...STEADY, front_load: 0.5 } });
    expect(Math.round(plannedOn(g, '2027-01-01'))).toBe(10);
    expect(Math.round(plannedOn(g, '2027-03-31'))).toBe(3);
    expect(plannedOn(g, '2027-04-01')).toBe(0);
  });

  it('plans three quarters of an aggressive goal by halfway', () => {
    expect(planned(goal({ schedule: { ...STEADY, front_load: 1 } }), '2027-02-14')).toBe(450);
  });
});

describe('days of the week, dates off and monthly amounts', () => {
  const monWedFri = { ...STEADY, weekdays: [1, 3, 5] };

  it('leaves rest days out of a total goal without changing the target', () => {
    const g = goal({ schedule: monWedFri });
    expect(isRestDay(g, '2027-01-05')).toBe(true); // a Tuesday
    expect(isRestDay(g, '2027-01-06')).toBe(false);
    expect(isRestDay(g, '2026-12-29')).toBe(false); // a Tuesday outside the goal
    expect(plannedOn(g, '2027-01-05')).toBe(0);
    expect(planned(g, '2027-03-31')).toBe(600);
    expect(nextWorkDay(g, '2027-01-05')).toBe('2027-01-06');
    expect(nextWorkDay(g, '2027-03-31')).toBeNull();
    expect(nextWorkDay(g, '2026-12-01')).toBe('2027-01-01');
  });

  it('a daily goal only counts its days, a weekly one splits the week over them', () => {
    const daily = goal({ frequency_type: 'daily', target_value: 2, end_date: '2027-01-14', schedule: monWedFri });
    expect(planTotal(daily)).toBe(12); // Fri 1, Mon-Wed-Fri, Mon, Wed 13
    const weekly = goal({ frequency_type: 'weekly', target_value: 15, end_date: '2027-01-14', schedule: monWedFri });
    expect(planTotal(weekly)).toBe(30);
    expect(planned(weekly, '2027-01-05')).toBe(10);
  });

  it('moves the work of dates off to other days for a total, and skips it for a daily goal', () => {
    const schedule = { ...STEADY, days_off: [{ from: '2027-01-05', to: '2027-01-08' }] };
    const total = goal({ end_date: '2027-01-10', target_value: 60, schedule });
    expect(planned(total, '2027-01-04')).toBe(40);
    expect(planned(total, '2027-01-08')).toBe(40);
    expect(planned(total, '2027-01-10')).toBe(60);
    expect(planTotal(goal({ end_date: '2027-01-10', frequency_type: 'daily', target_value: 3, schedule }))).toBe(18);
    expect(isRestDay(total, '2027-01-06')).toBe(true);
  });

  it('follows monthly amounts, in proportion when they no longer add up', () => {
    const month_amounts = { '2027-01': 100, '2027-02': 200, '2027-03': 300 };
    expect(months(goal({ schedule: { ...STEADY, front_load: 1, month_amounts } }), '2027-01', '2027-02', '2027-03'))
      .toEqual([100, 200, 300]);
    expect(months(goal({ target_value: 300, schedule: { ...STEADY, month_amounts } }), '2027-01', '2027-02', '2027-03'))
      .toEqual([50, 100, 150]);
  });

  it('falls back to every day when a schedule leaves none', () => {
    const g = goal({ end_date: '2027-01-02', schedule: { ...STEADY, weekdays: [3] } }); // Fri and Sat
    expect(planned(g, '2027-01-01')).toBe(300);
    expect(isRestDay(g, '2027-01-01')).toBe(false);
  });

  it('ignores a slider on a daily goal', () => {
    const g = goal({ frequency_type: 'daily', target_value: 2, schedule: { ...STEADY, front_load: 1 } });
    expect(planned(g, '2027-01-10')).toBe(20);
  });
});

describe('phases: cut to 150, then bulk to 160', () => {
  const g = goal({
    goal_type: 'measurement', start_value: 158, target_value: 160, end_date: '2027-07-31',
    schedule: { ...STEADY, phases: [{ until: '2027-03-31', reading: 150 }] },
  });

  it('follows the path', () => {
    expect(planned(g, '2027-02-14')).toBe(154);
    expect(planned(g, '2027-03-31')).toBe(150);
    expect(planned(g, '2027-05-31')).toBe(155);
    expect(planned(g, '2027-07-31')).toBe(160);
    expect(planCurve(g)).toHaveLength(212);
  });

  it('lower is better before the turn and higher after it', () => {
    expect(phaseOn(g, '2027-02-14')).toMatchObject({ index: 0, count: 2, from: 158, to: 150, until: '2027-03-31', direction: -1 });
    expect(phaseOn(g, '2027-04-01')).toMatchObject({ index: 1, from: 150, to: 160, from_date: '2027-04-01', direction: 1 });
    expect(paceOf(g, 153.6, '2027-02-14').onTrack).toBe(true);
    expect(paceOf(g, 154.6, '2027-05-31').onTrack).toBe(false);
    expect(paceOf(g, 155.4, '2027-05-31').onTrack).toBe(true);
  });

  it('measures progress along the path: 8 down, then 10 up', () => {
    expect(progressOf(g, 154, '2027-02-14')).toBeCloseTo((4 / 18) * 100);
    expect(progressOf(g, 148, '2027-03-20')).toBeCloseTo((8 / 18) * 100); // past the turning point early
    expect(progressOf(g, 155, '2027-05-31')).toBeCloseTo((13 / 18) * 100);
    expect(progressOf(g, 149, '2027-04-10')).toBeCloseTo((8 / 18) * 100); // wrong way: only what is over
    expect(progressOf(g, 160, '2027-07-31')).toBeCloseTo(100);
  });

  it('skips turning points outside the dates', () => {
    const moved = { ...g, start_date: '2027-04-05' };
    expect(phaseOn(moved, '2027-04-10')).toMatchObject({ index: 0, count: 1, from: 158, to: 160 });
  });

  it('has no pace while holding a reading', () => {
    const hold = { ...g, start_value: 150 };
    expect(paceOf(hold, 151, '2027-02-01')).toMatchObject({ expected: 150, onTrack: null, percentage: 0 });
  });
});

describe('monthProgress', () => {
  it('judges a long goal by its share of the month', () => {
    const g = goal({ schedule: { ...STEADY, front_load: 0.5 } });
    expect(monthProgress(g, '2027-01', 0, 281, '2027-01-31')).toMatchObject({ done: 281, percentage: expect.closeTo(102.4, 0) });
    expect(monthProgress(g, '2027-02', 281, 354, '2027-02-10')).toMatchObject({ done: 73, percentage: expect.closeTo(39.1, 0) });
    expect(monthProgress(g, '2027-05', 600, 600, '2027-05-10')).toBeNull();
  });

  it('counts a goal that finished early as done in the months left', () => {
    expect(monthProgress(goal(), '2027-03', 600, 600, '2027-03-01')).toMatchObject({ done: 0, percentage: 100 });
  });

  it('has no percentage when nothing was planned', () => {
    const g = goal({ schedule: { ...STEADY, days_off: [{ from: '2027-02-01', to: '2027-02-28' }] } });
    expect(monthProgress(g, '2027-02', 300, 320, '2027-02-28')).toEqual({ planned: 0, done: 20, percentage: null });
  });

  it('measures a reading by the way it moved in the month', () => {
    const g = goal({
      goal_type: 'measurement', start_value: 158, target_value: 160, end_date: '2027-07-31',
      schedule: { ...STEADY, phases: [{ until: '2027-03-31', reading: 150 }] },
    });
    const jan = monthProgress(g, '2027-01', 158, 155.4, '2027-01-31')!;
    expect(jan.planned).toBeCloseTo(155.24, 1);
    expect(jan.done).toBe(155.4);
    expect(jan.percentage).toBeCloseTo(94.4, 0);
    // April starts from the turning point, whatever March ended on
    const april = monthProgress(g, '2027-04', 150, 152.5, '2027-04-30')!;
    expect(april.percentage).toBeCloseTo((2.5 / ((10 * 30) / 122)) * 100, 0);
  });
});

describe('a weight goal logged in calories', () => {
  const cut = goal({
    goal_type: 'measurement', start_date: '2027-01-01', end_date: '2027-03-08', start_value: 180, target_value: 172.6,
    schedule: { ...STEADY, phases: [{ until: '2027-01-31', reading: 176.6 }, { until: '2027-02-07', reading: 177.6 }] },
  });

  it('is on pace right on the plan, though its readings are rounded when stored', () => {
    expect(paceOf(cut, 177.1714, '2027-02-04').onTrack).toBe(true);
    expect(paceOf(cut, 179.8904, '2027-01-01').onTrack).toBe(true);
    expect(paceOf(cut, 177.16, '2027-02-04').onTrack).toBe(false);
  });
});
