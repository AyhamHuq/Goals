import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PracticeEvent } from '../store';
import { setToday, smallFamily } from './helpers';

/* The rules a member can run into, as the server has them, and what the store announces. */

const TODAY = '2027-02-10';
type Fam = ReturnType<typeof smallFamily>;
let f: Fam;
let reading: string;

beforeEach(() => {
  setToday(TODAY);
  f = smallFamily();
  reading = f.type('Reading', [['pages', 1], ['chapters', 20]]);
});
afterEach(() => {
  vi.useRealTimers();
});

const february = { period_key: '2027-02' };

/** What `work` is refused with: "400 Unknown season". */
function refusal(work: () => unknown): string {
  try {
    work();
  } catch (err) {
    return `${(err as { status: number }).status} ${(err as Error).message}`;
  }
  return 'not refused';
}

describe('logging', () => {
  it('stays inside the goal dates, also when an entry is moved', () => {
    const id = f.goal(f.me, reading, { start_date: '2027-02-05', end_date: '2027-02-20' });
    const outside = "400 That day is outside this goal's dates";
    expect(refusal(() => f.store.logAmount(f.me, id, '2027-02-04', 5))).toBe(outside);
    expect(refusal(() => f.store.logAmount(f.me, id, '2027-02-21', 5))).toBe(outside);
    const entry = f.store.logAmount(f.me, id, '2027-02-05', 5);
    expect(refusal(() => f.store.editEntry(f.me, entry.id, { logged_for: '2027-02-04' }))).toBe(outside);
    expect(f.store.editEntry(f.me, entry.id, { value: 7, note: 'more' })).toMatchObject({ value: 7, note: 'more', logged_for: '2027-02-05' });
  });

  it('waits for a goal to be approved, and never works once it is refused', () => {
    const chess = f.store.proposeType(f.me, { name: 'Chess', icon: 'star', goal_type: 'accumulation', units: [{ name: 'games' }] });
    const id = f.goal(f.me, chess.id, { ...february, unit: 'games' });
    expect(refusal(() => f.store.logAmount(f.me, id, TODAY, 1))).toBe('409 goal_not_active');
    f.store.decide({ approved: false });
    expect(refusal(() => f.store.logAmount(f.me, id, TODAY, 1))).toBe('409 goal_not_active');
  });

  it('converts units that both have a rate, and only those', () => {
    const id = f.goal(f.me, reading, february);
    expect(f.store.logAmount(f.me, id, TODAY, 2, 'chapters')).toMatchObject({ value: 40, logged_unit: 'chapters', logged_value: 2 });
    f.store.data.types[0].units.push({ ...f.store.data.types[0].units[1], id: 'x', name: 'books', to_base: null });
    for (const unit of ['books', 'laps']) {
      expect(refusal(() => f.store.log(f.me, { goal_id: id, value: 1, logged_unit: unit, logged_value: 1, logged_for: TODAY }))).toBe(
        '400 Unit cannot be converted for this goal type',
      );
    }
  });

  it('takes a change only on a reading, and edits it only as a change', () => {
    const total = f.goal(f.me, reading, february);
    expect(refusal(() => f.store.log(f.me, { goal_id: total, change: -5, logged_for: TODAY }))).toMatch(/^400 Only a latest reading/);
    const weight = f.type('Weight', [['pounds', 1]], 'measurement');
    const id = f.goal(f.me, weight, { ...february, unit: 'pounds', start_value: 180 });
    const change = f.store.log(f.me, { goal_id: id, change: -1, logged_for: TODAY });
    const weighIn = f.store.log(f.me, { goal_id: id, value: 178, logged_for: TODAY });
    expect(refusal(() => f.store.editEntry(f.me, change.id, { value: 170 }))).toMatch(/^400 This entry is a change/);
    expect(refusal(() => f.store.editEntry(f.me, weighIn.id, { change: -1 }))).toBe('400 This entry is not a change');
  });

  it("only works on one's own goals", () => {
    const id = f.goal(f.layla, reading, february);
    const entry = f.store.logAmount(f.layla, id, TODAY, 1);
    expect(refusal(() => f.store.logAmount(f.me, id, TODAY, 1))).toBe('404 Goal not found');
    expect(refusal(() => f.store.editEntry(f.me, entry.id, { value: 2 }))).toMatch(/^404/);
    expect(refusal(() => f.store.deleteEntry(f.me, entry.id))).toMatch(/^404/);
    expect(refusal(() => f.store.updateGoal(f.me, id, { title: 'Mine' }))).toMatch(/^404/);
    expect(refusal(() => f.store.deleteGoal(f.me, id))).toMatch(/^404/);
  });
});

describe('goals', () => {
  it.each([
    ['an unknown type', { category_id: 'nope', ...february }, 'Unknown category'],
    ['an unknown unit', { unit: 'laps', ...february }, 'Unknown unit for this goal type'],
    ['dates the wrong way round', { start_date: '2027-02-05', end_date: '2027-02-01' }, 'The end date is before the start date'],
    ['more than five years', { start_date: '2027-02-05', end_date: '2032-02-05' }, 'A goal can run for at most 5 years'],
    ['an unknown season', { season_id: 'nope' }, 'Unknown season'],
    ['an unknown big goal', { ...february, big_goal_id: 'nope' }, 'Unknown big goal'],
  ])('refuses %s', (_name, over, message) => {
    expect(refusal(() => f.goal(f.me, reading, over))).toBe(`400 ${message}`);
  });

  it('needs a start for a reading', () => {
    const weight = f.type('Weight', [['pounds', 1]], 'measurement');
    expect(refusal(() => f.goal(f.me, weight, { ...february, unit: 'pounds' }))).toBe('400 start_value is required for measurement goals');
  });

  it('takes its dates from a season until they are set by hand', () => {
    const season = f.store.addSeason({ name: 'Spring', start_date: '2027-02-01', end_date: '2027-04-10' });
    const id = f.goal(f.me, reading, { season_id: season.id });
    expect(f.store.data.goals[0]).toMatchObject({ start_date: '2027-02-01', end_date: '2027-04-10', period_key: '2027-02', season_id: season.id });
    expect(f.store.updateGoal(f.me, id, { end_date: '2027-03-31' })).toMatchObject({ season_id: null, end_date: '2027-03-31' });
  });

  it('drops monthly amounts when the target changes', () => {
    const id = f.goal(f.me, reading, {
      start_date: '2027-02-01', end_date: '2027-03-31',
      schedule: { front_load: 0, weekdays: [1, 3], month_amounts: { '2027-02': 40, '2027-03': 60 }, days_off: [], phases: [] },
    });
    expect(f.store.updateGoal(f.me, id, { title: 'Read' }).schedule?.month_amounts).toEqual({ '2027-02': 40, '2027-03': 60 });
    expect(f.store.updateGoal(f.me, id, { target_value: 200 }).schedule).toMatchObject({ month_amounts: null, weekdays: [1, 3] });
  });

  it('takes its entries and cheers with it when deleted', () => {
    const id = f.goal(f.me, reading, february);
    f.store.logAmount(f.me, id, TODAY, 5);
    f.store.cheer(f.layla, id, TODAY);
    f.store.deleteGoal(f.me, id);
    expect([f.store.data.goals, f.store.data.entries, f.store.data.cheers]).toEqual([[], [], []]);
  });

  it('carries over last month: all or none, once per type, a reading from where it ended', () => {
    const weight = f.type('Weight', [['pounds', 1]], 'measurement');
    const old = f.goal(f.me, reading, { period_key: '2027-01' });
    const scale = f.goal(f.me, weight, { period_key: '2027-01', unit: 'pounds', start_value: 180, target_value: 176 });
    f.store.logAmount(f.me, scale, '2027-01-20', 177.5);
    expect(refusal(() => f.store.carryOver(f.me, [{ from_goal_id: old, target_value: 5 }, { from_goal_id: 'nope', target_value: 5 }]))).toMatch(/^404/);
    expect(f.store.data.goals).toHaveLength(2);
    const made = f.store.carryOver(f.me, [{ from_goal_id: old, target_value: 120 }, { from_goal_id: scale, target_value: 175 }]);
    expect(made).toMatchObject([
      { period_key: '2027-02', target_value: 120, start_value: null },
      { period_key: '2027-02', target_value: 175, start_value: 177.5 },
    ]);
    expect(refusal(() => f.store.carryOver(f.me, [{ from_goal_id: old, target_value: 5 }]))).toBe('409 You already have a Reading goal this month');
  });
});

describe('proposals', () => {
  it('wait for the admin, and goals follow the decision', () => {
    const chess = f.store.proposeType(f.me, { name: 'Chess', icon: 'star', goal_type: 'accumulation', units: [{ name: 'games' }] });
    const laps = f.store.proposeUnit(f.me, reading, { name: 'poems', to_base: 2 });
    const byType = f.goal(f.me, chess.id, { ...february, unit: 'games' });
    const byUnit = f.goal(f.me, reading, { ...february, unit: 'poems' });
    const status = (id: string) => f.store.data.goals.find((g) => g.id === id)!.status;
    expect([status(byType), status(byUnit)]).toEqual(['pending', 'pending']);
    expect(refusal(() => f.goal(f.layla, chess.id, { ...february, unit: 'games' }))).toBe('400 Unknown category');
    expect(f.store.waiting().map((w) => w.name)).toEqual(['poems', 'Chess']);

    f.store.decide({ id: chess.id, approved: true });
    expect([status(byType), status(byUnit)]).toEqual(['active', 'pending']);
    f.store.decide({ id: laps.id, approved: false, note: 'Use pages' });
    expect([status(byUnit), f.store.waiting()]).toEqual(['rejected', []]);
    // Moving it to an approved unit makes it active again
    expect(f.store.updateGoal(f.me, byUnit, { unit: 'pages' }).status).toBe('active');
  });

  it('cannot reuse a name', () => {
    const again = { name: 'reading', icon: 'book', goal_type: 'accumulation' as const, units: [{ name: 'pages' }] };
    expect(refusal(() => f.store.proposeType(f.me, again))).toBe('409 A goal type with that name already exists');
    expect(refusal(() => f.store.proposeUnit(f.me, reading, { name: 'Pages', to_base: 2 }))).toBe('409 That unit already exists on this goal type');
    expect(refusal(() => f.store.proposeUnit(f.me, reading, { name: 'verses' }))).toMatch(/^400.*to_base is required/);
  });
});

describe('days, cheers and big goals', () => {
  it('refuses the future, and cheering oneself', () => {
    const id = f.goal(f.me, reading, february);
    expect(refusal(() => f.store.closeOut(f.me, '2027-02-11'))).toBe('400 Cannot mark a future date as complete');
    expect(refusal(() => f.store.cheer(f.me, id, TODAY))).toBe('400 Cannot like your own goal');
    expect(f.store.cheer(f.layla, id, TODAY)).toEqual([f.layla]);
    expect(f.store.cheer(f.layla, id, TODAY)).toEqual([f.layla]);
    expect(f.store.uncheer(f.layla, id, TODAY)).toEqual([]);
  });

  it('makes a big goal and its smaller goals all or none', () => {
    const smaller = (unit: string) => ({
      user_id: f.me, category_id: reading, title: 'Read', target_value: 10, unit, frequency_type: 'total' as const, ...february,
    });
    const make = (...units: string[]) => f.store.createBigGoal(f.me, { title: 'Read it all', note: null, target_date: null, goals: units.map(smaller) });
    expect(refusal(() => make('pages', 'laps'))).toMatch(/^400 Unknown unit/);
    expect([f.store.data.bigGoals, f.store.data.goals]).toEqual([[], []]);

    const { id } = make('pages', 'chapters');
    expect(refusal(() => f.store.updateBigGoal(f.me, id, { achieved_on: '2027-02-11' }))).toMatch(/^400/);
    expect(f.store.updateBigGoal(f.me, id, { achieved_on: TODAY })).toMatchObject({ achieved_on: TODAY, title: 'Read it all' });
    expect(f.store.updateBigGoal(f.me, id, { achieved_on: null }).achieved_on).toBeNull();
    f.store.deleteBigGoal(f.me, id);
    expect(f.store.data.goals.map((g) => g.big_goal_id)).toEqual([null, null]);
  });
});

describe('events', () => {
  it('announces what was done and by whom, and nothing that was refused', () => {
    const heard: PracticeEvent[] = [];
    const stop = f.store.on((e) => heard.push(e));
    const id = f.goal(f.me, reading, february);
    const entry = f.store.logAmount(f.me, id, TODAY, 5);
    f.store.editEntry(f.me, entry.id, { value: 6 });
    f.store.closeOut(f.me, TODAY);
    f.store.cheer(f.layla, id, TODAY);
    refusal(() => f.store.cheer(f.me, id, TODAY));
    f.store.deleteEntry(f.me, entry.id);
    expect(heard.map((e) => [e.type, e.by])).toEqual([
      ['goal-created', f.me], ['logged', f.me], ['entry-edited', f.me], ['day-closed', f.me], ['cheered', f.layla], ['entry-deleted', f.me],
    ]);
    expect(heard[1]).toMatchObject({ goal: { id }, entry: { logged_for: TODAY } });
    stop();
    f.store.reopen(f.me, TODAY);
    expect(heard).toHaveLength(6);
  });
});
