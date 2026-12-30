import { describe, expect, it } from 'vitest';
import type { PlanGoal } from '../../../../../utils/goalPlan';
import { averageNote, reviewDetail, scheduleWords, sliderName } from '../describe';
import { BareGoal, draftProblem, monthsFromPlan, newScheduleDraft, plannedGoal, savedSchedule } from '../scheduleDraft';

const quran: BareGoal = {
  start_date: '2027-01-01',
  end_date: '2027-03-31',
  frequency_type: 'total',
  goal_type: 'accumulation',
  target_value: 600,
  start_value: null,
};
const weight: BareGoal = { ...quran, goal_type: 'measurement', target_value: 160, start_value: 158, end_date: '2027-07-31' };
const draft = (over = {}) => ({ ...newScheduleDraft(null), ...over });
const planned = (over: object, goal: BareGoal = quran): PlanGoal => plannedGoal(draft(over), goal);

describe('the schedule draft', () => {
  it('is null until something is changed, and reads a stored schedule back', () => {
    expect(savedSchedule(draft(), quran)).toBeNull();
    const stored = savedSchedule(draft({ frontLoad: 0.5, weekdays: [1, 2] }), quran)!;
    expect(savedSchedule(newScheduleDraft(stored), quran)).toEqual(stored);
  });

  it('writes only what the kind of goal has', () => {
    const all = { frontLoad: 1, weekdays: [1], phases: [{ until: '2027-03-31', reading: '150' }] };
    expect(savedSchedule(draft(all), { ...quran, frequency_type: 'daily' })).toMatchObject({ front_load: 0, phases: [] });
    expect(savedSchedule(draft(all), weight)).toMatchObject({ front_load: 1, weekdays: null, phases: [{ reading: 150 }] });
  });

  it('asks for month amounts that add up and turning points that are filled in', () => {
    expect(draftProblem(draft({ months: { '2027-01': '100', '2027-02': '200' } }), quran)).toBe(
      'The months add up to 300, not 600',
    );
    expect(draftProblem(draft({ phases: [{ until: '2027-03-31', reading: '' }] }), weight)).toMatch(/reading and a date/);
    expect(draftProblem(draft({ phases: [{ until: '2027-12-31', reading: '150' }] }), weight)).toMatch(/before the end/);
    expect(draftProblem(draft({ phases: [{ until: '2027-03-31', reading: '158' }] }), weight)).toMatch(/differ/);
    expect(draftProblem(draft(), quran)).toBeNull();
  });

  it('starts the months from the plan, adding up to the target', () => {
    const months = monthsFromPlan(planned({ frontLoad: 0.5 }));
    expect(months).toEqual({ '2027-01': '274', '2027-02': '187', '2027-03': '139' });
  });
});

describe('the words for a schedule', () => {
  it('names the slider positions', () => {
    expect([0, 0.2, 0.5, 1].map(sliderName)).toEqual(['Steady', 'A little early', 'Front-loaded', 'Aggressive']);
  });

  it('says what a day asks for at first and at the end', () => {
    expect(scheduleWords(planned({ frontLoad: 0.5 }), 'pages')).toEqual({
      name: 'Front-loaded',
      line: '10 pages a day at first, easing to 3.4',
    });
    expect(scheduleWords(planned({}), 'pages')).toEqual({ name: 'Steady', line: '6.7 pages a day' });
    expect(scheduleWords(planned({ frontLoad: 0.5, weekdays: [0, 1, 2, 3, 4, 6] }), 'pages').line).toMatch(
      /on each of your 6 days at first/,
    );
  });

  it('says which days are worked on when the months are set by hand', () => {
    const months = { '2027-01': '200', '2027-02': '200', '2027-03': '200' };
    expect(scheduleWords(planned({ months }), 'pages')).toEqual({ name: 'Month by month', line: 'Amounts set by you' });
    expect(scheduleWords(planned({ months, weekdays: [1, 3, 5] }), 'pages').line).toBe('Amounts set by you, on 3 days a week');
  });

  it('describes a path with turning points', () => {
    const goal = planned({ phases: [{ until: '2027-03-31', reading: '150' }] }, weight);
    expect(scheduleWords(goal, 'lbs')).toEqual({ name: 'Down to 150, then up to 160', line: 'The same change every week' });
    expect(reviewDetail(goal, 'lbs')).toBe('Steady, turning on Mar 31');
  });

  it('compares the hardest weeks with my average', () => {
    const average = { days: 28, per_day: 9, unit: 'pages' };
    expect(averageNote(planned({ frontLoad: 0.5 }), 'pages', average, 1)).toEqual({
      tone: 'over',
      text: "The first weeks ask for 10 pages a day. You've averaged 9.",
    });
    expect(averageNote(planned({}), 'pages', average, 1)?.tone).toBe('ok');
    expect(averageNote(planned({ months: { '2027-01': '100', '2027-02': '100', '2027-03': '400' } }), 'pages', average, 1)?.text).toMatch(
      /^The heaviest weeks ask for 13 pages/,
    );
  });
});
