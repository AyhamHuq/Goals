import { createContext, useContext } from 'react';
import type { Family } from './family';
import type { PracticeStore } from './store';

/** The real member behind the practice one, whose own data practice cannot see. */
export interface Visitor {
  id: string | null;
  /** Has goals of their own, or had them */
  hasGoals: boolean;
}

export interface PracticeControls {
  /** Is the app running in the practice family? */
  on: boolean;
  /** The chapter that was entered; null outside practice */
  chapter: string | null;
  /** The practice family: to act as someone in it and to hear what the member does. Null outside practice */
  store: PracticeStore | null;
  /** The ids the family was built with. Null outside practice */
  family: Family | null;
  /** Null outside practice */
  visitor: Visitor | null;
  /**
   * Starts a chapter in a fresh practice family, on `path` (Today unless given). Also moves from
   * one chapter to another, where `hasGoals` stays what it was. Rejects, changing nothing, when
   * practice cannot be loaded (offline).
   */
  enter: (chapter: string, path?: string, hasGoals?: boolean) => Promise<void>;
  /** Back to the real account, on `path` (Today unless given). */
  leave: (path?: string) => Promise<void>;
}

const outside: PracticeControls = {
  on: false,
  chapter: null,
  store: null,
  family: null,
  visitor: null,
  enter: () => Promise.reject(new Error('usePractice().enter needs a PracticeProvider')),
  leave: () => Promise.resolve(),
};

export const PracticeContext = createContext<PracticeControls>(outside);

/** Whether practice is on, and the way in and out of it. */
export const usePractice = (): PracticeControls => useContext(PracticeContext);
