import { describe, it, expect } from 'vitest';
import type { CategoryUnit, GoalWithProgress, UserGoalSummary } from '../../types';
import {
  defaultType,
  fmt,
  footnote,
  gridLines,
  headline,
  niceStep,
  paceLast7,
  placeEndLabels,
  rateText,
  runningTotals,
  toUnit,
  typeGroups,
  typeSub,
} from '../race';

const unit = (name: string, to_base: number | null, is_main = false): CategoryUnit => ({
  id: name,
  name,
  to_base,
  is_main,
  sort_order: 0,
});

const pages = unit('pages', 1, true);
const juz = unit('juz', 20);
const hizb = unit('hizb', 10);
const surahs = unit('surahs', null);
const quranUnits = [pages, juz, hizb, surahs];

function goal(
  categoryId: string | null,
  name: string,
  units: CategoryUnit[],
  overrides: Partial<GoalWithProgress> = {},
): GoalWithProgress {
  return {
    id: `g-${Math.random()}`,
    category_id: categoryId,
    category: categoryId ? { id: categoryId, name, units } : null,
    goal_type: 'accumulation',
    status: 'active',
    ...overrides,
  } as GoalWithProgress;
}

const person = (id: string, goals: GoalWithProgress[], ended: GoalWithProgress[] = []): UserGoalSummary => ({
  user: { id, display_name: id.toUpperCase(), avatar_color: '#000' },
  goals,
  ended,
});

describe('fmt', () => {
  it('rounds 100 and over to whole numbers', () => {
    expect(fmt(186.4)).toBe('186');
    expect(fmt(100)).toBe('100');
    expect(fmt(1234.6)).toBe('1235');
  });
  it('keeps one decimal below 100 and trims .0', () => {
    expect(fmt(12.34)).toBe('12.3');
    expect(fmt(12)).toBe('12');
    expect(fmt(12.04)).toBe('12');
    expect(fmt(0.25)).toBe('0.3');
    expect(fmt(0)).toBe('0');
  });
  it('never prints a negative zero', () => {
    expect(fmt(-0.01)).toBe('0');
  });
});

describe('toUnit', () => {
  it('divides main-unit amounts by to_base', () => {
    expect(toUnit(40, juz)).toBe(2);
    expect(toUnit(40, pages)).toBe(40);
    expect(toUnit(30, unit('hours', 60))).toBe(0.5);
  });
  it('leaves the amount alone for a unit with no rate', () => {
    expect(toUnit(40, surahs)).toBe(40);
  });
});

describe('runningTotals', () => {
  it('adds up the days', () => {
    expect(runningTotals([1, 0, 2, 3])).toEqual([1, 1, 3, 6]);
  });
  it('handles no days', () => {
    expect(runningTotals([])).toEqual([]);
  });
});

describe('paceLast7', () => {
  it('averages the last seven days', () => {
    expect(paceLast7([100, 0, 0, 0, 0, 0, 0, 7, 7, 7, 7, 7, 7, 7])).toBe(7);
  });
  it('divides by the days there are in the first week', () => {
    expect(paceLast7([6])).toBe(6);
    expect(paceLast7([2, 4, 0])).toBe(2);
  });
  it('is 0 with no days', () => {
    expect(paceLast7([])).toBe(0);
  });
});

describe('niceStep and gridLines', () => {
  it('picks 1, 2, 2.5, 5 or 10 times a power of ten for four steps', () => {
    expect(niceStep(186)).toBe(50); // 46.5 -> 50
    expect(niceStep(150)).toBe(50); // 37.5 -> 50
    expect(niceStep(40)).toBe(10);
    expect(niceStep(10)).toBe(2.5);
    expect(niceStep(8)).toBe(2);
    expect(niceStep(4)).toBe(1);
    expect(niceStep(0.8)).toBeCloseTo(0.2);
    expect(niceStep(1000)).toBe(250);
    expect(niceStep(1001)).toBe(500);
  });
  it('falls back to a sensible step with nothing logged', () => {
    expect(niceStep(0)).toBe(1);
    expect(niceStep(-3)).toBe(1);
  });
  it('builds five grid values from zero', () => {
    expect(gridLines(186)).toEqual({ step: 50, min: 0, max: 200, values: [0, 50, 100, 150, 200] });
    expect(gridLines(0).values).toEqual([0, 1, 2, 3, 4]);
  });
});

describe('placeEndLabels', () => {
  it('leaves well-spaced labels where they want to be', () => {
    expect(placeEndLabels([20, 60, 120], 13, 10, 214)).toEqual([20, 60, 120]);
  });
  it('pushes crowded labels at least the gap apart, top down', () => {
    const out = placeEndLabels([50, 52, 53], 13, 10, 214);
    expect(out).toEqual([50, 63, 76]);
  });
  it('clamps to the bottom and moves the others up', () => {
    const out = placeEndLabels([210, 211, 212], 13, 10, 214);
    expect(out).toEqual([188, 201, 214]);
  });
  it('clamps to the top', () => {
    expect(placeEndLabels([-5], 13, 10, 214)).toEqual([10]);
  });
  it('returns positions in the order it was given', () => {
    expect(placeEndLabels([100, 20], 13, 10, 214)).toEqual([100, 20]);
    expect(placeEndLabels([52, 50], 13, 10, 214)).toEqual([63, 50]);
  });
  it('handles no labels', () => {
    expect(placeEndLabels([], 13, 10, 214)).toEqual([]);
  });
});

describe('headline', () => {
  const m = (name: string, total: number, isMe = false) => ({ name, total, isMe });

  it('says how far behind the person ahead you are', () => {
    expect(headline([m('Layla', 186), m('You', 150, true), m('Omar', 142)], 'pages')).toBe(
      'You are 2nd, 36 pages behind Layla',
    );
  });
  it('measures the gap to the person directly ahead', () => {
    expect(headline([m('Layla', 186), m('Omar', 170), m('You', 150, true)], 'pages')).toBe(
      'You are 3rd, 20 pages behind Omar',
    );
  });
  it('says by how much you lead', () => {
    expect(headline([m('You', 150, true), m('Layla', 138), m('Omar', 100)], 'pages')).toBe('You lead by 12 pages');
  });
  it('names the leader when you have no line', () => {
    expect(headline([m('Layla', 186), m('Omar', 142)], 'pages')).toBe('Layla leads with 186 pages');
  });
  it('is level when tied for the lead', () => {
    expect(headline([m('Layla', 150), m('You', 150, true), m('Omar', 10)], 'pages')).toBe(
      'You are level with Layla for 1st',
    );
  });
  it('is level lower down too', () => {
    expect(headline([m('Layla', 186), m('Omar', 150), m('You', 150, true)], 'pages')).toBe(
      'You are level with Omar for 2nd',
    );
  });
  it('lists several people you are level with', () => {
    expect(headline([m('A', 5), m('B', 5), m('You', 5, true)], 'pages')).toBe('You are level with A and B for 1st');
  });
  it('treats amounts that print the same as level', () => {
    expect(headline([m('Layla', 150.04), m('You', 150, true)], 'pages')).toBe('You are level with Layla for 1st');
  });
  it('does not need the input sorted', () => {
    expect(headline([m('Omar', 142), m('You', 150, true), m('Layla', 186)], 'pages')).toBe(
      'You are 2nd, 36 pages behind Layla',
    );
  });
  it('copes with only you', () => {
    expect(headline([m('You', 150, true)], 'pages')).toBe('You lead with 150 pages');
  });
  it('is quiet with nobody', () => {
    expect(headline([], 'pages')).toBe('');
  });
});

describe('rateText', () => {
  it('names the main unit', () => {
    expect(rateText(pages, 'pages')).toBe('Main unit');
  });
  it('reads the bigger unit first: 1 juz = 20 pages', () => {
    expect(rateText(juz, 'pages')).toBe('1 juz = 20 pages');
    expect(rateText(hizb, 'pages')).toBe('1 hizb = 10 pages');
  });
  it('flips a unit smaller than the main one', () => {
    expect(rateText(unit('meters', 0.04), 'laps')).toBe('1 lap = 25 meters');
    expect(rateText(unit('minutes', 1 / 60), 'hours')).toBe('1 hour = 60 minutes');
  });
  it('uses the singular for the bigger unit', () => {
    expect(rateText(unit('hours', 60), 'minutes')).toBe('1 hour = 60 minutes');
  });
  it('has no text for a unit without a rate', () => {
    expect(rateText(surahs, 'pages')).toBeNull();
  });
});

describe('footnote', () => {
  const base = 'Every entry is converted, whatever unit it was logged in.';

  it('is just the converted note in the main unit', () => {
    expect(footnote(pages, 'pages', [])).toBe(base);
  });
  it('adds the rate when showing another unit', () => {
    expect(footnote(juz, 'pages', [])).toBe(`${base} 1 juz = 20 pages.`);
  });
  it('names a person who logs in a unit with no rate', () => {
    expect(footnote(pages, 'pages', [{ name: 'Omar', unit: 'km' }])).toBe(
      `${base} Omar logs in km, which has no rate yet.`,
    );
  });
  it('says "You log" for yourself', () => {
    expect(footnote(pages, 'pages', [{ name: 'You', unit: 'km' }])).toBe(`${base} You log in km, which has no rate yet.`);
  });
  it('combines people who share a unit, and one person with several units', () => {
    expect(
      footnote(pages, 'pages', [
        { name: 'Omar', unit: 'km' },
        { name: 'Sara', unit: 'km' },
        { name: 'Omar', unit: 'km' },
        { name: 'Adam', unit: 'steps' },
        { name: 'Adam', unit: 'laps' },
      ]),
    ).toBe(
      `${base} Omar and Sara log in km, which has no rate yet. Adam logs in steps and laps, which have no rate yet.`,
    );
  });
});

describe('typeGroups', () => {
  const quran = (extra: GoalWithProgress[] = []) => [goal('quran', 'Quran', quranUnits), ...extra];
  const users: UserGoalSummary[] = [
    person('me', [goal('quran', 'Quran', quranUnits), goal('learn', 'Learning', [unit('minutes', 1, true)])]),
    person('a', [goal('quran', 'Quran', quranUnits), goal('learn', 'Learning', [unit('minutes', 1, true)])]),
    person('b', [goal('quran', 'Quran', quranUnits), goal('swim', 'Swimming', [unit('laps', 1, true)])]),
    person('c', [goal('fit', 'Fitness', [unit('minutes', 1, true)]), goal('read', 'Reading', [unit('pages', 1, true)])]),
    person('d', [goal('fit', 'Fitness', [unit('minutes', 1, true)]), goal('read', 'Reading', [unit('pages', 1, true)])]),
    person('e', [goal('read', 'Reading', [unit('pages', 1, true)])]),
  ];

  it('still counts a goal that ended this month', () => {
    const swim = goal('swim', 'Swimming', [unit('laps', 1, true)]);
    const groups = typeGroups([person('me', [swim]), person('a', [], [swim])], 'me', '');
    expect(groups.map((g) => [g.key, g.types.map((t) => t.name)])).toEqual([['mine', ['Swimming']]]);
  });

  it('groups types by whether you track them and whether two people do', () => {
    const groups = typeGroups(users, 'me', '');
    expect(groups.map((g) => [g.key, g.title, g.types.map((t) => t.name)])).toEqual([
      ['mine', 'Your goal types', ['Quran', 'Learning']],
      ['others', 'Others in the family', ['Reading', 'Fitness']],
      ['solo', 'Nothing to compare yet', ['Swimming']],
    ]);
  });

  it('counts each person once however many goals they have in a type', () => {
    const two = [person('me', [...quran(), ...quran()]), person('a', quran())];
    const groups = typeGroups(two, 'me', '');
    expect(groups[0].types[0].people).toBe(2);
  });

  it('sorts a group by the number of people, then by name', () => {
    const groups = typeGroups(users, 'me', '');
    expect(groups[0].types.map((t) => t.people)).toEqual([3, 2]);
    expect(groups[1].types.map((t) => t.people)).toEqual([3, 2]);
  });

  it('keeps the type units, main first', () => {
    const quranType = typeGroups(users, 'me', '')[0].types[0];
    expect(quranType.units.map((u) => u.name)).toEqual(['pages', 'juz', 'hizb', 'surahs']);
  });

  it('includes measurement goals and leaves out goals with no type or awaiting approval', () => {
    const mixed = [
      person('me', [
        goal('weight', 'Weight', [unit('kg', 1, true)], { goal_type: 'measurement' }),
        goal(null, '', []),
        goal('quran', 'Quran', quranUnits, { status: 'pending' }),
      ]),
      person('a', [goal('weight', 'Weight', [unit('kg', 1, true)], { goal_type: 'measurement' })]),
    ];
    expect(typeGroups(mixed, 'me', '')).toMatchObject([
      { key: 'mine', types: [{ id: 'weight', name: 'Weight', people: 2 }] },
    ]);
  });

  it('filters by name, ignoring case, and drops empty groups', () => {
    const groups = typeGroups(users, 'me', '  QUR ');
    expect(groups.map((g) => g.key)).toEqual(['mine']);
    expect(groups[0].types.map((t) => t.name)).toEqual(['Quran']);
    expect(typeGroups(users, 'me', 'zzz')).toEqual([]);
  });

  it('describes a type: people, main unit and how many more', () => {
    const [quranType, learning] = typeGroups(users, 'me', '')[0].types;
    expect(typeSub(quranType)).toBe('3 people · pages + 3 more');
    expect(typeSub(learning)).toBe('2 people · minutes');
    const solo = typeGroups(users, 'me', '')[2].types[0];
    expect(typeSub(solo)).toBe('1 person · laps');
  });
});

describe('defaultType', () => {
  const users: UserGoalSummary[] = [
    person('me', [goal('learn', 'Learning', [unit('minutes', 1, true)])]),
    person('a', [goal('learn', 'Learning', [unit('minutes', 1, true)]), goal('read', 'Reading', [pages])]),
    person('b', [goal('read', 'Reading', [pages])]),
    person('c', [goal('read', 'Reading', [pages])]),
  ];

  it('prefers your most-tracked comparable type', () => {
    expect(defaultType(typeGroups(users, 'me', ''))?.name).toBe('Learning');
  });

  it('else takes the most-tracked comparable type', () => {
    expect(defaultType(typeGroups(users, 'nobody', ''))?.name).toBe('Reading');
  });

  it('is undefined when no type has two people', () => {
    expect(defaultType(typeGroups([person('me', [goal('learn', 'Learning', [pages])])], 'me', ''))).toBeUndefined();
    expect(defaultType([])).toBeUndefined();
  });
});
