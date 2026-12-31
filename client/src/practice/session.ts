import { practiceAdapterFor } from './adapter';
import { buildFamily } from './family';
import type { Family } from './family';
import type { PracticeAdapter } from './practiceMode';
import type { PracticeStore } from './store';

/*
 * What practice loads when someone enters it. Everything the main bundle does not need is reached
 * from here.
 */

/** The real member's name and colour, so the practice family feels like theirs. */
export interface PracticePerson {
  display_name: string;
  avatar_color: string;
}

/**
 * What a chapter adds to (or takes from) a fresh family, through the store's own methods:
 * the default export of scenarios/<chapter id>.ts. A chapter without a file gets the family as it is.
 */
export type Scenario = (store: PracticeStore, family: Family) => void;

export interface PracticeSession {
  chapter: string;
  store: PracticeStore;
  family: Family;
  adapter: PracticeAdapter;
}

const scenarios = import.meta.glob<Scenario>('./scenarios/*.ts', { eager: true, import: 'default' });

/** A fresh practice family for a chapter. */
export function startPractice(chapter: string, person: PracticePerson | null): PracticeSession {
  const family = buildFamily(person);
  scenarios[`./scenarios/${chapter}.ts`]?.(family.store, family);
  return { chapter, store: family.store, family, adapter: practiceAdapterFor(family.store) };
}
