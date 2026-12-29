/*
 * Ready-made ways to split a big goal into smaller goals: plain rules on the big goal's title, for
 * running, Quran, reading and weight. Every number is only a starting point the person can change,
 * and a reading's "from" is always theirs to fill in.
 */
import { addDays, addMonths, format, parseISO } from 'date-fns';
import type { Category, FrequencyType, GoalType } from '../types';
import { parsePositive } from '../utils/unitRates';

export interface Suggestion {
  key: string;
  /** The card's heading: "Build your mileage" */
  heading: string;
  /** The goal type to use, or to propose: its name, and which of the group's names mean the same */
  typeName: string;
  matches: RegExp;
  goalType: GoalType;
  icon: string;
  frequency: FrequencyType;
  /** Units it can be counted in, preferred first, each with its starting number (null: the person's) */
  units: [string, number | null][];
  /** A reading's target, when the title names it */
  to?: number | null;
  /** Ticked to begin with */
  checked: boolean;
  /** The title of the goal it becomes */
  title: (n: number, unit: string) => string;
}

export interface Breakdown {
  /** "a faster 5K", for "Ideas for a faster 5K" */
  about: string;
  suggestions: Suggestion[];
}

const strength: Suggestion = {
  key: 'strength',
  heading: 'Get stronger',
  typeName: 'Fitness',
  matches: /fitness|strength|gym|workout|exercise/i,
  goalType: 'accumulation',
  icon: 'pulse',
  frequency: 'weekly',
  units: [['minutes', 60], ['hours', 1]],
  checked: false,
  title: (n, unit) => `Strength training, ${n} ${unit} a week`,
};

const DISTANCES: { pattern: RegExp; name: string; miles: number; km: number }[] = [
  { pattern: /half[\s-]?marathon/, name: 'Half marathon', miles: 25, km: 40 },
  { pattern: /marathon/, name: 'Marathon', miles: 30, km: 48 },
  { pattern: /\b10\s?k\b/, name: '10K', miles: 20, km: 32 },
  { pattern: /\b5\s?k\b/, name: '5K', miles: 15, km: 24 },
];

/** "sub-20", "sub 24:30" and, over the longer distances, "sub-2" and "sub 1:45" (hours), in minutes. */
function timeToBeat(title: string, long: boolean): number | null {
  const found = /sub[\s-]?(\d+)(?::(\d{2}))?/.exec(title);
  if (!found) return null;
  const first = Number(found[1]);
  const second = Number(found[2] ?? 0);
  if (long && first < 10) return first * 60 + second;
  return Math.round((first + second / 60) * 100) / 100;
}

function running(title: string): Breakdown | null {
  // "5k" is money as often as distance
  if (/\b(save|saving|earn|money|salary)\b|[$£€]/.test(title)) return null;
  const distance = DISTANCES.find((d) => d.pattern.test(title));
  if (!distance && !/\b(running|jog|jogging|run (more|farther|further|\d+))\b/.test(title)) return null;

  const mileage: Suggestion = {
    key: 'mileage',
    heading: 'Build your mileage',
    typeName: 'Running',
    matches: /\brun|jog/i,
    goalType: 'accumulation',
    icon: 'pulse',
    frequency: 'weekly',
    units: [['miles', distance?.miles ?? 10], ['km', distance?.km ?? 16]],
    checked: true,
    title: (n, unit) => `Run ${n} ${unit} a week`,
  };
  const faster = distance && /\bsub[\s-]?\d|faster|quicker|\btime\b|\bpb\b/.test(title);
  if (!faster) return { about: distance ? `a ${distance.name.toLowerCase().replace('k', 'K')}` : 'your running', suggestions: [mileage, strength] };

  const name = distance.name;
  const time: Suggestion = {
    key: 'time',
    heading: 'Bring your time down',
    typeName: `${name} time`,
    matches: new RegExp(`^\\s*${name}\\s+time`, 'i'),
    goalType: 'measurement',
    icon: 'pulse',
    frequency: 'total',
    units: [['minutes', null]],
    to: timeToBeat(title, name.endsWith('arathon')),
    checked: true,
    title: (n) => `Get my ${name === '5K' || name === '10K' ? name : name.toLowerCase()} to ${n} min`,
  };
  return { about: `a faster ${name === '5K' || name === '10K' ? name : name.toLowerCase()}`, suggestions: [mileage, time, strength] };
}

const quranType = { typeName: 'Quran', matches: /qur.?an/i, goalType: 'accumulation', icon: 'book' } as const;

function quran(title: string): Breakdown | null {
  if (!/qur.?an|\bsurah?\b|hifz|\bjuz|khat(m|am|im)/.test(title)) return null;
  if (/memori[sz]|hifz/.test(title)) {
    return {
      about: 'memorising Quran',
      suggestions: [
        {
          ...quranType,
          key: 'memorise',
          heading: 'Learn new verses',
          frequency: 'weekly',
          units: [['pages', 2]],
          checked: true,
          title: (n, unit) => `Memorise ${n} ${unit} a week`,
        },
        {
          ...quranType,
          key: 'review',
          heading: 'Review what you know',
          frequency: 'weekly',
          units: [['pages', 10]],
          checked: true,
          title: (n, unit) => `Review ${n} ${unit} a week`,
        },
      ],
    };
  }
  if (!/finish|complete|\bread|khat/.test(title)) return null;
  return {
    about: 'finishing the Quran',
    suggestions: [
      {
        ...quranType,
        key: 'khatm',
        heading: 'Read it cover to cover',
        frequency: 'total',
        units: [['pages', 604], ['juz', 30]],
        checked: true,
        title: () => 'Read the whole Quran',
      },
    ],
  };
}

function reading(title: string): Breakdown | null {
  if (!/\bread(ing)?\b|\bbooks?\b/.test(title)) return null;
  const count = /(\d+)\s*books?\b/.exec(title);
  const pages: Suggestion = {
    key: 'pages',
    heading: 'Read a little every day',
    typeName: 'Reading',
    matches: /reading/i,
    goalType: 'accumulation',
    icon: 'bookmark',
    frequency: 'daily',
    units: [['pages', 20]],
    checked: true,
    title: (n, unit) => `Read ${n} ${unit} a day`,
  };
  const books: Suggestion = {
    ...pages,
    key: 'books',
    heading: 'Count the books you finish',
    typeName: 'Books',
    matches: /reading|books?/i,
    frequency: 'total',
    units: [['books', count ? Number(count[1]) : null]],
    title: (n, unit) => `Read ${n} ${n === 1 ? unit.replace(/s$/, '') : unit}`,
  };
  return { about: 'more reading', suggestions: count ? [pages, books] : [pages] };
}

function weight(title: string): Breakdown | null {
  if (!/\bweigh|\blbs?\b|\bkgs?\b|\bpounds?\b|\bbulk/.test(title)) return null;
  // "Lose 10 lbs" names a change, not where to get to
  const change = /\b(lose|gain|drop|put on)\s+\d/.test(title);
  const named = /\b(?:to|under|below|reach|weigh|at)\s+(\d+(?:\.\d+)?)/.exec(title);
  const units: Suggestion['units'] = [['lbs', null], ['kg', null]];
  if (/\bkgs?\b|\bkilo/.test(title)) units.reverse();
  return {
    about: 'your weight',
    suggestions: [
      {
        key: 'weight',
        heading: 'Move your weight',
        typeName: 'Weight',
        matches: /weight/i,
        goalType: 'measurement',
        icon: 'scale',
        frequency: 'total',
        units,
        to: !change && named ? Number(named[1]) : null,
        checked: true,
        title: (n, unit) => `Reach ${n} ${unit}`,
      },
      { ...strength, key: 'move', heading: 'Move most weeks', units: [['minutes', 150], ['hours', 2.5]], title: (n, unit) => `Exercise ${n} ${unit} a week` },
    ],
  };
}

/** The suggestions for a big goal's title, or null when there is nothing to suggest. */
export function matchBreakdown(title: string): Breakdown | null {
  const text = title.toLowerCase();
  // Quran first, so "read the Quran" is not taken for general reading
  return quran(text) ?? running(text) ?? reading(text) ?? weight(text);
}

/** A suggestion fitted to the group's goal types. */
export interface ResolvedSuggestion {
  suggestion: Suggestion;
  /** null: the group has no such type, so it is proposed */
  categoryId: string | null;
  typeName: string;
  icon: string | null;
  unit: string;
  /** The starting number of an amount; null when the person has to say */
  amount: number | null;
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function resolveSuggestion(suggestion: Suggestion, categories: Category[]): ResolvedSuggestion {
  const ofKind = categories.filter((c) => c.goal_type === suggestion.goalType);
  const named = ofKind.filter((c) => same(c.name, suggestion.typeName));
  const candidates = [...named, ...ofKind.filter((c) => !named.includes(c) && suggestion.matches.test(c.name))];
  for (const category of candidates) {
    for (const [wanted, amount] of suggestion.units) {
      const unit = category.units.find((u) => same(u.name, wanted));
      if (unit) return { suggestion, categoryId: category.id, typeName: category.name, icon: category.icon, unit: unit.name, amount };
    }
  }
  // A type of that very name in other units: a second one could not be proposed, so count in its own
  const [own] = named;
  if (own) {
    const unit = own.units.find((u) => u.is_main) ?? own.units[0];
    return { suggestion, categoryId: own.id, typeName: own.name, icon: own.icon, unit: unit?.name ?? '', amount: null };
  }
  const [unit, amount] = suggestion.units[0];
  return { suggestion, categoryId: null, typeName: suggestion.typeName, icon: suggestion.icon, unit, amount };
}

const iso = (date: Date) => format(date, 'yyyy-MM-dd');

/** Smaller goals run from today to the by-when date, or for three months; the server takes up to five years. */
export function smallerGoalDates(today: string, byWhen: string | null): { start: string; end: string } {
  const from = parseISO(today);
  if (!byWhen) return { start: today, end: iso(addDays(addMonths(from, 3), -1)) };
  const longest = iso(addDays(addMonths(from, 60), -1));
  return { start: today, end: byWhen > longest ? longest : byWhen };
}

/** What the person has typed on a suggestion's card. */
export interface SuggestionValues {
  amount: string;
  from: string;
  to: string;
}

/** The goal a filled-in suggestion becomes, without its type's id; null while a number is missing. */
export function suggestedGoal(resolved: ResolvedSuggestion, values: SuggestionValues, dates: { start: string; end: string }) {
  const { suggestion, unit } = resolved;
  const reading = suggestion.goalType === 'measurement';
  const target = parsePositive(reading ? values.to : values.amount);
  const from = parsePositive(values.from);
  if (target === null || (reading && from === null)) return null;
  return {
    title: suggestion.title(target, unit),
    target_value: target,
    unit,
    frequency_type: suggestion.frequency,
    start_date: dates.start,
    end_date: dates.end,
    ...(reading && { start_value: from as number }),
  };
}
