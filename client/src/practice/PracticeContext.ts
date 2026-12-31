import { createContext, useContext } from 'react';
import type { PracticeStore } from './store';

export interface PracticeControls {
  /** Is the app running in the practice family? */
  on: boolean;
  /** The chapter that was entered; null outside practice */
  chapter: string | null;
  /** The practice family: to act as someone in it and to hear what the member does. Null outside practice */
  store: PracticeStore | null;
  /**
   * Starts a chapter in a fresh practice family, on `path` (Today unless given). Also moves from
   * one chapter to another. Rejects, changing nothing, when practice cannot be loaded (offline).
   */
  enter: (chapter: string, path?: string) => Promise<void>;
  /** Back to the real account, on `path` (Today unless given). */
  leave: (path?: string) => Promise<void>;
}

const outside: PracticeControls = {
  on: false,
  chapter: null,
  store: null,
  enter: () => Promise.reject(new Error('usePractice().enter needs a PracticeProvider')),
  leave: () => Promise.resolve(),
};

export const PracticeContext = createContext<PracticeControls>(outside);

/** Whether practice is on, and the way in and out of it. */
export const usePractice = (): PracticeControls => useContext(PracticeContext);
