import { describe, expect, it } from 'vitest';
import type { Goal } from '../../../../types';
import { overlapNote, paceCheck, readingRate } from '../checks';

const base = { average: { days: 28, per_day: 9, unit: 'pages' }, unit: 'pages', toBase: 1 };
const range = { start: '2027-01-01', end: '2027-03-31' };

describe('paceCheck', () => {
  it('is on track when the plan needs no more than the average', () => {
    expect(paceCheck({ ...base, ...range, frequency: 'total', target: 600 })).toEqual({
      tone: 'ok',
      text: "You've averaged 9 pages a day over the last 4 weeks. This needs 6.7.",
    });
  });

  it('leads with the need when it is above the average', () => {
    expect(paceCheck({ ...base, ...range, frequency: 'total', target: 1200 })).toEqual({
      tone: 'over',
      text: "This needs 13.3 pages a day. You've averaged 9 over the last 4 weeks.",
    });
  });

  it('works out daily and weekly targets per day', () => {
    expect(paceCheck({ ...base, ...range, frequency: 'daily', target: 5 })?.text).toContain('This needs 5.');
    expect(paceCheck({ ...base, ...range, frequency: 'weekly', target: 70 })?.text).toContain('This needs 10 ');
  });

  it('converts the average to the chosen unit and says how far back it goes', () => {
    const check = paceCheck({
      ...base,
      average: { days: 10, per_day: 20, unit: 'pages' },
      unit: 'juz',
      toBase: 20,
      start: '2027-01-01',
      end: '2027-01-01',
      frequency: 'total',
      target: 1,
    });
    expect(check?.text).toBe("You've averaged 1 juz a day over the last 10 days. This needs 1.");
  });

  it('says nothing without data, a rate or a target', () => {
    const goal = { ...range, frequency: 'total' as const, target: 600 };
    expect(paceCheck({ ...base, ...goal, average: undefined })).toBeNull();
    expect(paceCheck({ ...base, ...goal, average: { days: 28, per_day: null, unit: 'pages' } })).toBeNull();
    expect(paceCheck({ ...base, ...goal, toBase: null })).toBeNull();
    expect(paceCheck({ ...base, ...goal, target: null })).toBeNull();
  });
});

describe('readingRate', () => {
  it('spreads the change over the weeks', () => {
    expect(readingRate({ from: 158, to: 150, unit: 'lbs', start: '2027-01-01', end: '2027-03-31' })).toBe(
      'About 0.6 lbs a week.',
    );
  });

  it('says nothing when there is no change to speak of', () => {
    expect(readingRate({ from: 158, to: 158, unit: 'lbs', ...range })).toBeNull();
    expect(readingRate({ from: null, to: 150, unit: 'lbs', ...range })).toBeNull();
  });
});

const goal = (over: Partial<Goal>): Goal =>
  ({
    id: 'g1',
    category_id: 'c1',
    start_date: '2027-01-01',
    end_date: '2027-03-31',
    status: 'active',
    is_archived: false,
    ...over,
  }) as Goal;

describe('overlapNote', () => {
  const note = (goals: Goal[], today = '2027-01-15', excludeId?: string) =>
    overlapNote({ goals, categoryId: 'c1', typeName: 'Quran', ...range, today, excludeId });
  const tail = " A log counts toward one goal, so you'd pick which one each time.";

  it('names a goal that is running', () => {
    expect(note([goal({})])).toBe(`You already have a Quran goal running until Mar 31.${tail}`);
  });

  it('gives both dates for one that has not started, or is over', () => {
    expect(note([goal({ start_date: '2027-02-01', end_date: '2027-02-28' })])).toBe(
      `You already have a Quran goal from Feb 1 to 28.${tail}`,
    );
    expect(note([goal({ end_date: '2027-01-10' })])).toBe(`You already have a Quran goal from Jan 1 to 10.${tail}`);
  });

  it('ignores other types, other dates, refused and archived goals, and the goal itself', () => {
    expect(
      note(
        [
          goal({ category_id: 'c2' }),
          goal({ start_date: '2027-04-01', end_date: '2027-04-30' }),
          goal({ status: 'rejected' }),
          goal({ is_archived: true }),
          goal({ id: 'mine' }),
        ],
        '2027-01-15',
        'mine',
      ),
    ).toBeNull();
  });
});
