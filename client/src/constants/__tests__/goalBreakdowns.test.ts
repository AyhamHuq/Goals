import { describe, expect, it } from 'vitest';
import type { Category, GoalType } from '../../types';
import { matchBreakdown, resolveSuggestion, smallerGoalDates, suggestedGoal } from '../goalBreakdowns';

const category = (id: string, name: string, units: string[], goal_type: GoalType = 'accumulation'): Category => ({
  id,
  name,
  icon: 'pulse',
  sort_order: 0,
  goal_type,
  units: units.map((u, i) => ({ id: `${id}-${i}`, name: u, to_base: i === 0 ? 1 : 2, is_main: i === 0, sort_order: i })),
  goals_this_month: 0,
});

const keys = (title: string) => matchBreakdown(title)?.suggestions.map((s) => s.key) ?? [];
const suggestion = (title: string, key: string) => matchBreakdown(title)!.suggestions.find((s) => s.key === key)!;

describe('matchBreakdown', () => {
  it.each([
    ['Run a sub-20 5K', 'a faster 5K', ['mileage', 'time', 'strength']],
    ['SUB 45 10k', 'a faster 10K', ['mileage', 'time', 'strength']],
    ['Run a half marathon', 'a half marathon', ['mileage', 'strength']],
    ['Finish a marathon', 'a marathon', ['mileage', 'strength']],
    ['Finish the Quran', 'finishing the Quran', ['khatm']],
    ['Memorise Surah Al-Kahf', 'memorising Quran', ['memorise', 'review']],
    ['Become a hafiz: hifz', 'memorising Quran', ['memorise', 'review']],
    ['Read 12 books this year', 'more reading', ['pages', 'books']],
    ['Read every day', 'more reading', ['pages']],
    ['Get down to 150 lbs', 'your weight', ['weight', 'move']],
    ['Lose weight', 'your weight', ['weight', 'move']],
  ])('%s', (title, about, expected) => {
    expect(matchBreakdown(title)?.about).toBe(about);
    expect(keys(title)).toEqual(expected);
  });

  it.each(['Learn Arabic', 'Save 5k for a car', 'Run a business', 'Be kinder', ''])(
    'has nothing to suggest for "%s"',
    (title) => expect(matchBreakdown(title)).toBeNull(),
  );

  it('takes the time to reach from the title and never guesses where someone starts', () => {
    expect(suggestion('Run a sub-20 5K', 'time').to).toBe(20);
    expect(suggestion('Sub 24:30 5k', 'time').to).toBe(24.5);
    expect(suggestion('Sub-2 half marathon', 'time').to).toBe(120);
    expect(suggestion('Sub 1:45 half marathon', 'time').to).toBe(105);
  });

  it('takes a weight or a number of books only when the title names one', () => {
    expect(suggestion('Get down to 150 lbs', 'weight').to).toBe(150);
    expect(suggestion('Weigh 70 kg', 'weight').to).toBe(70);
    expect(suggestion('Lose 10 lbs', 'weight').to).toBeNull();
    expect(suggestion('Lose weight', 'weight').to).toBeNull();
    expect(resolveSuggestion(suggestion('Read 12 books', 'books'), []).amount).toBe(12);
  });
});

describe('resolveSuggestion', () => {
  const fitness = category('fit', 'Fitness', ['minutes', 'hours']);
  const running = category('run', 'Running', ['km', 'miles']);
  const mileage = suggestion('Run a 5K', 'mileage');

  it("uses the group's own type and unit when one matches", () => {
    expect(resolveSuggestion(mileage, [fitness, running])).toMatchObject({
      categoryId: 'run',
      typeName: 'Running',
      unit: 'miles',
      amount: 15,
    });
    expect(resolveSuggestion(mileage, [category('run', 'Running', ['km'])])).toMatchObject({ unit: 'km', amount: 24 });
  });

  it('is a new type when the group has none that matches', () => {
    expect(resolveSuggestion(mileage, [fitness])).toMatchObject({ categoryId: null, typeName: 'Running', unit: 'miles' });
  });

  it('leaves the number empty when a type of the same name counts in something else', () => {
    expect(resolveSuggestion(mileage, [category('run', 'Running', ['runs'])])).toMatchObject({
      categoryId: 'run',
      unit: 'runs',
      amount: null,
    });
  });

  it('matches a latest-reading suggestion only to a latest-reading type', () => {
    const time = suggestion('Run a sub-20 5K', 'time');
    expect(resolveSuggestion(time, [category('t', '5K time', ['minutes'])]).categoryId).toBeNull();
    expect(resolveSuggestion(time, [category('t', '5K Time', ['minutes'], 'measurement')])).toMatchObject({
      categoryId: 't',
      typeName: '5K Time',
    });
  });

  it('puts kilograms first for a title in kilograms', () => {
    expect(resolveSuggestion(suggestion('Weigh 70 kg', 'weight'), []).unit).toBe('kg');
    const weight = category('w', 'Weight', ['lbs', 'kg'], 'measurement');
    expect(resolveSuggestion(suggestion('Weigh 70 kg', 'weight'), [weight]).unit).toBe('kg');
  });
});

describe('smallerGoalDates', () => {
  it('runs from today to the by-when date', () => {
    expect(smallerGoalDates('2027-02-10', '2027-05-31')).toEqual({ start: '2027-02-10', end: '2027-05-31' });
    expect(smallerGoalDates('2027-02-10', '2027-02-10')).toEqual({ start: '2027-02-10', end: '2027-02-10' });
  });

  it('runs three months without one, and at most five years', () => {
    expect(smallerGoalDates('2026-12-15', null)).toEqual({ start: '2026-12-15', end: '2027-03-14' });
    expect(smallerGoalDates('2027-02-10', '2040-01-01').end).toBe('2032-02-09');
  });
});

describe('suggestedGoal', () => {
  const dates = { start: '2027-02-10', end: '2027-05-31' };

  it('names a goal from its numbers', () => {
    const mileage = resolveSuggestion(suggestion('Run a sub-20 5K', 'mileage'), []);
    expect(suggestedGoal(mileage, { amount: '12', from: '', to: '' }, dates)).toEqual({
      title: 'Run 12 miles a week',
      target_value: 12,
      unit: 'miles',
      frequency_type: 'weekly',
      start_date: '2027-02-10',
      end_date: '2027-05-31',
    });
  });

  it('takes a reading from where it starts to where it should get', () => {
    const time = resolveSuggestion(suggestion('Run a sub-20 5K', 'time'), []);
    expect(suggestedGoal(time, { amount: '', from: '24.5', to: '20' }, dates)).toMatchObject({
      title: 'Get my 5K to 20 min',
      target_value: 20,
      start_value: 24.5,
      frequency_type: 'total',
    });
  });

  it.each([
    ['time', { amount: '', from: '', to: '20' }],
    ['time', { amount: '', from: '24', to: '' }],
    ['mileage', { amount: '0', from: '', to: '' }],
  ])('is nothing while a %s number is missing', (key, values) => {
    expect(suggestedGoal(resolveSuggestion(suggestion('Run a sub-20 5K', key), []), values, dates)).toBeNull();
  });
});
