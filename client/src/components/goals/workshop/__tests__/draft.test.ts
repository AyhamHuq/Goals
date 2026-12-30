import { describe, expect, it } from 'vitest';
import type { Goal } from '../../../../types';
import { datesLabel, draftRange, draftToPayload, endChoices, monthsIn, newDraft, ownDates, startChoices } from '../draft';

const context = {
  userId: 'u1',
  categoryId: 'c1',
  unit: 'pages',
  goalType: 'accumulation' as const,
  periodKey: '2027-01',
};

const goal = (over: Partial<Goal> = {}): Goal => ({
  id: 'g1',
  user_id: 'u1',
  category_id: 'c1',
  period_key: '2027-01',
  start_date: '2027-01-01',
  end_date: '2027-03-31',
  schedule: null,
  season_id: null,
  title: '',
  target_value: 600,
  unit: 'pages',
  frequency_type: 'total',
  goal_type: 'accumulation',
  start_value: null,
  status: 'active',
  is_archived: false,
  created_at: '',
  updated_at: '',
  ...over,
});

describe('endChoices', () => {
  it('offers the next month ends, the half year and the year', () => {
    expect(endChoices('2027-01-01')).toEqual(['2027-02-28', '2027-03-31', '2027-06-30', '2027-12-31']);
  });

  it('never repeats a date', () => {
    expect(endChoices('2027-04-15')).toEqual(['2027-05-31', '2027-06-30', '2027-12-31']);
    expect(endChoices('2027-10-20')).toEqual(['2027-11-30', '2027-12-31']);
  });

  it('moves on to the next half and year rather than offering the current month', () => {
    expect(endChoices('2026-12-29')).toEqual(['2027-01-31', '2027-02-28', '2027-06-30', '2027-12-31']);
    expect(endChoices('2027-06-02')).toEqual(['2027-07-31', '2027-08-31', '2027-12-31']);
  });
});

describe('startChoices', () => {
  it('offers this month in its first week, then today, and always the next month', () => {
    expect(startChoices('2027-01-01')).toEqual(['2027-01-01', '2027-02-01']);
    expect(startChoices('2027-01-07')).toEqual(['2027-01-01', '2027-02-01']);
    expect(startChoices('2027-01-08')).toEqual(['2027-01-08', '2027-02-01']);
    expect(startChoices('2026-12-29')).toEqual(['2026-12-29', '2027-01-01']);
  });
});

describe('newDraft', () => {
  it('starts several months from the next 1st once a month is nearly over', () => {
    expect(newDraft('2026-12-29').when.monthsStart).toBe('2027-01-01');
    expect(newDraft('2027-01-15').when.monthsStart).toBe('2027-01-15');
    expect(newDraft('2027-01-03').when.monthsStart).toBe('2027-01-01');
  });

  it("offers an edited goal's own start too, and keeps it", () => {
    const { when } = newDraft('2027-02-10', goal());
    expect(when.monthsStart).toBe('2027-01-01');
    expect(when.starts).toEqual(['2027-01-01', '2027-02-10', '2027-03-01']);
  });
});

describe('the kind an edited goal opens as', () => {
  const kind = (over: Partial<Goal>) => newDraft('2027-02-10', goal(over)).when.kind;

  it('is several months when it could have been picked there', () => {
    expect(kind({})).toBe('months');
    expect(kind({ start_date: '2027-02-10', end_date: '2027-06-30' })).toBe('months');
  });

  it('is its own dates otherwise, one month when it is one', () => {
    expect(kind({ end_date: '2027-03-15' })).toBe('own');
    expect(kind({ end_date: '2027-04-30' })).toBe('own');
    expect(kind({ end_date: '2027-01-31' })).toBe('month');
  });
});

describe('draftRange', () => {
  it('is the month after the viewed one for next month', () => {
    const next = newDraft('2026-12-29');
    next.when.kind = 'next';
    expect(draftRange(next, '2026-12')).toEqual({ start: '2027-01-01', end: '2027-01-31' });
  });

  const draft = newDraft('2027-01-15');

  it('is the viewed month for "this month"', () => {
    expect(draftRange(draft, '2026-02')).toEqual({ start: '2026-02-01', end: '2026-02-28' });
  });

  it('runs from the chosen start for several months', () => {
    const months = { ...draft, when: { ...draft.when, kind: 'months' as const, monthsStart: '2027-02-01', end: '2027-03-31' } };
    expect(draftRange(months, '2026-11')).toEqual({ start: '2027-02-01', end: '2027-03-31' });
  });

  it("keeps a goal's own start when it is extended", () => {
    const edited = newDraft('2027-02-10', goal());
    const months = { ...edited, when: { ...edited.when, kind: 'months' as const, end: '2027-06-30' } };
    expect(draftRange(months, '2027-01')).toEqual({ start: '2027-01-01', end: '2027-06-30' });
  });
});

describe('ownDates', () => {
  it('starts a new goal today, or on the 1st in its first week', () => {
    expect(ownDates(newDraft('2026-12-29'), '2026-12', '2026-12-29')).toEqual({ start: '2026-12-29', end: '2026-12-31' });
    expect(ownDates(newDraft('2027-01-04'), '2027-01', '2027-01-04')).toEqual({ start: '2027-01-01', end: '2027-01-31' });
  });

  it('keeps the dates of an edited goal and of another month being viewed', () => {
    const month = newDraft('2027-01-20', goal({ end_date: '2027-01-31' }));
    expect(ownDates(month, '2027-01', '2027-01-20')).toEqual({ start: '2027-01-01', end: '2027-01-31' });
    expect(ownDates(newDraft('2026-12-29'), '2027-01', '2026-12-29')).toEqual({ start: '2027-01-01', end: '2027-01-31' });
  });
});

describe('newDraft for a goal', () => {
  it('reads a calendar month as "this month"', () => {
    expect(newDraft('2027-01-15', goal({ end_date: '2027-01-31' })).when.kind).toBe('month');
  });

  it('reads other dates as own dates', () => {
    expect(newDraft('2027-01-15', goal({ end_date: '2027-03-15' })).when).toMatchObject({
      kind: 'own',
      start: '2027-01-01',
      end: '2027-03-15',
    });
  });
});

describe('leaving a season', () => {
  const onSeason = () => goal({ season_id: 's1', start_date: '2027-02-08', end_date: '2027-03-08' });
  const payload = (when: Partial<ReturnType<typeof newDraft>['when']>) => {
    const editing = onSeason();
    const draft = newDraft('2027-02-10', editing);
    return draftToPayload({ ...draft, when: { ...draft.when, ...when } }, { ...context, editing });
  };

  it('says so when the goal keeps the dates as its own', () => {
    const data = payload({ kind: 'own' });
    expect(data).toMatchObject({ season_id: null });
    expect(data).not.toHaveProperty('start_date');
  });

  it('sends new dates with it, and nothing while it stays', () => {
    expect(payload({ kind: 'own', end: '2027-03-20' })).toMatchObject({ season_id: null, start_date: '2027-02-08', end_date: '2027-03-20' });
    expect(payload({ kind: 'season' })).not.toHaveProperty('season_id');
  });
});

describe('monthsIn', () => {
  it('lists the months a range touches, across a year', () => {
    expect(monthsIn('2026-12-15', '2027-02-01')).toEqual(['2026-12', '2027-01', '2027-02']);
  });

  it('gives up after a year', () => {
    expect(monthsIn('2027-01-01', '2030-12-31')).toHaveLength(12);
  });
});

describe('datesLabel', () => {
  it('shortens a range inside one month and names both years when they differ', () => {
    expect(datesLabel('2027-01-01', '2027-01-31')).toBe('Jan 1 to 31');
    expect(datesLabel('2027-01-01', '2027-03-31')).toBe('Jan 1 to Mar 31');
    expect(datesLabel('2026-12-01', '2027-02-28')).toBe('Dec 1, 2026 to Feb 28, 2027');
    expect(datesLabel('2027-01-09', '2027-01-09')).toBe('Jan 9');
  });
});

describe('draftToPayload', () => {
  const draft = () => {
    const d = newDraft('2027-01-15');
    return { ...d, details: { ...d.details, title: '  Khatm ', target: '600' } };
  };

  it('sends the month for "this month"', () => {
    expect(draftToPayload(draft(), context)).toEqual({
      user_id: 'u1',
      category_id: 'c1',
      period_key: '2027-01',
      title: 'Khatm',
      target_value: 600,
      unit: 'pages',
      frequency_type: 'total',
      goal_type: 'accumulation',
    });
  });

  it('sends dates otherwise', () => {
    const d = draft();
    const payload = draftToPayload(
      { ...d, when: { ...d.when, kind: 'own', start: '2027-01-10', end: '2027-02-09' } },
      context,
    );
    expect(payload).toMatchObject({ start_date: '2027-01-10', end_date: '2027-02-09' });
    expect(payload).not.toHaveProperty('period_key');
  });

  it('sends a reading goal as a total with its start', () => {
    const d = draft();
    const payload = draftToPayload(
      { ...d, details: { ...d.details, start: '158', target: '150', frequency: 'daily' } },
      { ...context, goalType: 'measurement' },
    );
    expect(payload).toMatchObject({ frequency_type: 'total', start_value: 158, target_value: 150 });
  });

  it('leaves unchanged dates out of an edit', () => {
    const editing = goal();
    const d = newDraft('2027-02-10', editing);
    const payload = draftToPayload(d, { ...context, editing });
    expect(payload).not.toHaveProperty('start_date');
    expect(payload).not.toHaveProperty('end_date');
    expect(payload).not.toHaveProperty('period_key');
  });

  it('sends both dates of an edit when one changed', () => {
    const editing = goal();
    const d = newDraft('2027-02-10', editing);
    const payload = draftToPayload({ ...d, when: { ...d.when, end: '2027-02-28' } }, { ...context, editing });
    expect(payload).toMatchObject({ start_date: '2027-01-01', end_date: '2027-02-28' });
  });
});
