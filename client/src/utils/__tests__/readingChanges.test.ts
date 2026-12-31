import { describe, expect, it } from 'vitest';
import { changeEntry, makeGoal, makeWeightGoal, readingEntry } from '../../test/makeGoal';
import { paceDeltaText } from '../pace';
import {
  changeDirection, changeText, changeUnitOf, dayChangeText, firstChangeUnit, plannedChange, readingName, readingUnits,
} from '../readingChanges';

const change = changeEntry;
const weighIn = readingEntry(179.4);
const weight = makeWeightGoal;

describe('changeUnitOf', () => {
  it('is the unit of the changes, also right after a weigh-in', () => {
    expect(changeUnitOf(weight())).toBe('calories');
    expect(changeUnitOf(weight({ recent_entries: [weighIn, change(-500)] }))).toBe('calories');
  });
  it('is null for goals logged by readings or amounts', () => {
    expect(changeUnitOf(weight({ recent_entries: [weighIn] }))).toBeNull();
    expect(changeUnitOf(makeGoal())).toBeNull();
  });
});

describe('what the plan asks of a day', () => {
  it('is in calories, down in January and up in the week before Ramadan', () => {
    expect(plannedChange(weight(), '2027-01-04', 'calories')).toBeCloseTo(-383.9, 0);
    expect(plannedChange(weight(), '2027-02-04', 'calories')).toBeCloseTo(500, 0);
    expect(plannedChange(weight(), '2027-02-10', 'calories')).toBeCloseTo(-603.4, 0);
    expect(changeDirection(weight(), '2027-01-04')).toBe(-1);
    expect(changeDirection(weight(), '2027-02-04')).toBe(1);
  });
  it('is offered in the finest unit', () => {
    expect(firstChangeUnit(weight())).toBe('calories');
    expect(firstChangeUnit(weight({ category: null }))).toBe('pounds');
  });
});

describe('words', () => {
  it('says which way a change went', () => {
    expect(changeText(-500, 'calories')).toBe('500 calories down');
    expect(changeText(1, 'calories')).toBe('1 calorie up');
    expect(changeText(0, 'calories')).toBe('No change');
  });
  it('names a weight reading a weigh-in', () => {
    expect(readingName('lbs')).toBe('Weigh-in');
    expect(readingName('calories')).toBe('New reading');
  });
  it('gives a weight in weight units only', () => {
    expect(readingUnits(weight())).toEqual(['pounds']);
    expect(readingUnits(weight({ unit: 'calories' }))).toEqual(['pounds', 'calories']);
  });
  it('says how the day stands against the plan', () => {
    expect(dayChangeText(weight(), '2027-01-04', true)).toBe('Plan today: 384 calories down');
    expect(dayChangeText(weight({ day_entries: [change(-300), change(-200)] }), '2027-01-04', true)).toBe(
      'Today: 500 calories down (plan 384)',
    );
    expect(dayChangeText(weight({ day_entries: [change(200)] }), '2027-01-04', false)).toBe(
      'This day: 200 calories up (plan 384 calories down)',
    );
    expect(dayChangeText(weight({ recent_entries: [weighIn] }), '2027-01-04', true)).toBeNull();
  });
  it('gives the distance from the plan in calories', () => {
    expect(paceDeltaText(weight(), '2027-01-04')).toBe('485 calories behind pace');
    expect(paceDeltaText(weight({ current_value: 179.4184, on_track: true }), '2027-01-04')).toBe('500 calories ahead of pace');
    expect(paceDeltaText(weight({ current_value: 179.5613, on_track: true }), '2027-01-04')).toBe('Right on pace');
    expect(paceDeltaText(weight({ recent_entries: [weighIn] }), '2027-01-04')).toBe('0.1 pounds behind pace');
  });
});
