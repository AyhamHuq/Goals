import fs from 'fs';
import path from 'path';
import { GoalSchedule, PlanGoal, isRestDay, workDaysBetween } from '../goalPlan';
import { carriedSchedule, defaultSchedule, fitSchedule, scheduleProblem, tidySchedule } from '../goalSchedule';

const sched = (over: Partial<GoalSchedule> = {}): GoalSchedule => ({ ...defaultSchedule(), ...over });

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
const weight = (over: Partial<PlanGoal> = {}) =>
  goal({ goal_type: 'measurement', target_value: 160, start_value: 158, end_date: '2027-07-31', ...over });
const problem = (schedule: Partial<GoalSchedule>, base: PlanGoal = goal()) =>
  scheduleProblem({ ...base, schedule: sched(schedule) });
const off = (from: string, to = from) => ({ from, to });
const turn = (until: string, reading: number) => ({ until, reading });

it('client/src/utils/goalSchedule.ts is a copy of server/src/services/goalSchedule.ts', () => {
  const read = (file: string) =>
    fs.readFileSync(path.join(__dirname, '../../../..', file), 'utf-8').replace(/\r\n/g, '\n');
  expect(read('client/src/utils/goalSchedule.ts')).toBe(read('server/src/services/goalSchedule.ts'));
});

describe('workDaysBetween', () => {
  it('counts the days that are not rest days, ends included, inside the goal', () => {
    const g = goal({ schedule: sched({ weekdays: [1, 3, 5], days_off: [off('2027-01-04', '2027-01-06')] }) });
    for (const [from, to] of [['2027-01-01', '2027-03-31'], ['2027-01-04', '2027-01-04'], ['2027-02-10', '2027-02-28']]) {
      let expected = 0;
      for (let d = new Date(`${from}T00:00:00Z`); d.toISOString().slice(0, 10) <= to; d.setUTCDate(d.getUTCDate() + 1)) {
        if (!isRestDay(g, d.toISOString().slice(0, 10))) expected++;
      }
      expect(workDaysBetween(g, from, to)).toBe(expected);
    }
    expect(workDaysBetween(goal(), '2026-12-01', '2027-01-05')).toBe(5);
    expect(workDaysBetween(goal(), '2027-02-02', '2027-02-01')).toBe(0);
  });
});

describe('tidySchedule', () => {
  it('stores a schedule that changes nothing as null, all seven days as every day', () => {
    expect(tidySchedule(null)).toBeNull();
    expect(tidySchedule(sched())).toBeNull();
    expect(tidySchedule(sched({ weekdays: [0, 1, 2, 3, 4, 5, 6] }))).toBeNull();
    expect(tidySchedule(sched({ front_load: 0.5, weekdays: [6, 0, 1, 2, 3, 4, 5] }))).toEqual(sched({ front_load: 0.5 }));
    expect(tidySchedule(sched({ weekdays: [5, 1] }))).toEqual(sched({ weekdays: [1, 5] }));
  });
});

describe('scheduleProblem', () => {
  it('accepts a goal without a schedule, and every control a total goal has', () => {
    expect(scheduleProblem(goal())).toBeNull();
    expect(problem({ front_load: 1, weekdays: [1], days_off: [off('2027-02-14', '2027-02-20')] })).toBeNull();
    expect(problem({ month_amounts: { '2027-01': 100, '2027-02': 200, '2027-03': 300 } })).toBeNull();
  });

  it('refuses what a kind of goal does not have', () => {
    for (const frequency_type of ['daily', 'weekly'] as const) {
      const g = goal({ frequency_type });
      expect(problem({ weekdays: [1], days_off: [off('2027-02-01')] }, g)).toBeNull();
      expect(problem({ front_load: 0.5 }, g)).toMatch(/slider/);
      expect(problem({ month_amounts: { '2027-01': 600 } }, g)).toMatch(/total goal/);
      expect(problem({ phases: [turn('2027-02-01', 5)] }, g)).toMatch(/latest reading/i);
    }
    expect(problem({ phases: [turn('2027-02-01', 5)] })).toMatch(/latest reading/i);
    expect(problem({ front_load: 1, days_off: [off('2027-02-01')], phases: [turn('2027-03-31', 150)] }, weight())).toBeNull();
    expect(problem({ weekdays: [1] }, weight())).toMatch(/days of the week/);
    expect(problem({ month_amounts: { '2027-01': 160 } }, weight())).toMatch(/total goal/);
  });

  it('keeps dates off inside the goal, in order and apart', () => {
    expect(problem({ days_off: [off('2027-01-01'), off('2027-03-31')] })).toBeNull();
    expect(problem({ days_off: [off('2026-12-31', '2027-01-02')] })).toMatch(/inside/);
    expect(problem({ days_off: [off('2027-03-30', '2027-04-01')] })).toMatch(/inside/);
    expect(problem({ days_off: [off('2027-02-05', '2027-02-01')] })).toMatch(/end before/);
    expect(problem({ days_off: [off('2027-02-01', '2027-02-05'), off('2027-02-05', '2027-02-08')] })).toMatch(/overlap/);
    expect(problem({ days_off: [off('2027-03-01'), off('2027-02-01')] })).toMatch(/order/);
  });

  it('takes month amounts only for months of the goal that add up to the target', () => {
    expect(problem({ month_amounts: { '2027-01': 600 } })).toBeNull();
    expect(problem({ month_amounts: { '2027-01': 200.004, '2027-02': 400 } })).toBeNull();
    expect(problem({ month_amounts: { '2027-01': 200, '2027-02': 360 } })).toBe('The months add up to 560, not 600');
    expect(problem({ month_amounts: { '2027-01': 600, '2027-04': 0 } })).toMatch(/outside/);
    expect(problem({ month_amounts: { '2027-01': 700, '2027-02': -100 } })).toMatch(/below zero/);
    expect(problem({ month_amounts: { '2027-02': 600 }, days_off: [off('2027-02-01', '2027-02-28')] })).toMatch(
      /February has no day/,
    );
  });

  it('takes turning points in date order inside the dates, each a change of direction or size', () => {
    const at = (...phases: GoalSchedule['phases']) => problem({ phases }, weight());
    expect(at(turn('2027-03-31', 150), turn('2027-05-31', 156), turn('2027-06-30', 157))).toBeNull();
    expect(at(turn('2027-01-01', 150))).toMatch(/after the start date and before the end date/);
    expect(at(turn('2027-07-31', 150))).toMatch(/after the start date and before the end date/);
    expect(at(turn('2027-05-31', 150), turn('2027-03-31', 156))).toMatch(/date order/);
    expect(at(turn('2027-03-31', 150), turn('2027-03-31', 156))).toMatch(/date order/);
    expect(at(turn('2027-03-31', 158))).toMatch(/differ from the reading before/);
    expect(at(turn('2027-03-31', 150), turn('2027-05-31', 150))).toMatch(/differ from the reading before/);
    expect(at(turn('2027-03-31', 160))).toMatch(/differ from your target/);
    expect(at(turn('2027-03-31', 0))).toMatch(/above zero/);
  });

  it('leaves at least one day to work on, in each part of a reading goal', () => {
    const week = { start_date: '2027-01-04', end_date: '2027-01-08' }; // Monday to Friday
    expect(problem({ weekdays: [0] }, goal(week))).toMatch(/at least one day/);
    expect(problem({ days_off: [off('2027-01-04', '2027-01-08')] }, goal(week))).toMatch(/at least one day/);
    expect(problem({ phases: [turn('2027-03-31', 150)], days_off: [off('2027-04-01', '2027-07-31')] }, weight())).toMatch(
      /at least one day/,
    );
  });
});

describe('fitSchedule', () => {
  const fit = (schedule: Partial<GoalSchedule>, base: PlanGoal = goal()) => fitSchedule({ ...base, schedule: sched(schedule) });

  it('keeps a schedule that still fits', () => {
    const kept = sched({ front_load: 0.5, weekdays: [1, 2], days_off: [off('2027-02-01')] });
    expect(fit(kept)).toEqual(kept);
  });

  it('clips dates off to the dates and drops the ones outside', () => {
    const short = goal({ start_date: '2027-02-01', end_date: '2027-02-28' });
    expect(fit({ days_off: [off('2027-01-02'), off('2027-01-30', '2027-02-02'), off('2027-03-05')] }, short)).toEqual(
      sched({ days_off: [off('2027-02-01', '2027-02-02')] }),
    );
  });

  it('drops month amounts for months the goal no longer touches', () => {
    expect(fit({ front_load: 1, month_amounts: { '2027-04': 600 } })).toEqual(sched({ front_load: 1 }));
  });

  it('drops turning points that no longer fit', () => {
    const phases = [turn('2027-03-31', 150), turn('2027-05-31', 156), turn('2027-09-30', 150)];
    expect(fit({ phases }, weight({ target_value: 156 }))).toEqual(sched({ phases: [turn('2027-03-31', 150)] }));
    expect(fit({ phases }, weight({ start_value: 150 }))).toEqual(sched({ phases: [turn('2027-05-31', 156)] }));
  });

  it('drops everything the new kind does not have', () => {
    const all = {
      front_load: 0.5,
      weekdays: [1],
      month_amounts: { '2027-01': 600 },
      days_off: [off('2027-02-01')],
      phases: [turn('2027-03-01', 150)],
    };
    expect(fit(all, goal({ frequency_type: 'daily' }))).toEqual(sched({ weekdays: [1], days_off: all.days_off }));
    expect(fit(all, weight())).toEqual(sched({ front_load: 0.5, days_off: all.days_off, phases: all.phases }));
  });

  it('gives a day to work on back when none is left', () => {
    const week = goal({ start_date: '2027-01-04', end_date: '2027-01-08' });
    expect(fit({ weekdays: [0], front_load: 1 }, week)).toEqual(sched({ front_load: 1 }));
    expect(fit({ days_off: [off('2027-01-01', '2027-02-01')] }, week)).toBeNull();
  });
});

it('carries the slider and the days of the week into the next goal, and nothing tied to dates', () => {
  expect(carriedSchedule(null)).toBeNull();
  expect(carriedSchedule(sched({ days_off: [off('2027-02-01')] }))).toBeNull();
  expect(
    carriedSchedule(sched({ front_load: 0.5, weekdays: [1], month_amounts: { '2027-01': 1 }, days_off: [off('2027-01-01')] })),
  ).toEqual(sched({ front_load: 0.5, weekdays: [1] }));
});
