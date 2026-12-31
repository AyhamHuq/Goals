import type { InternalAxiosRequestConfig, AxiosResponse } from 'axios';

/*
 * Whether the app is running in the practice family (the tour), for code outside React. This is all
 * of practice that is in the main bundle besides PracticeProvider; the family itself (session.ts)
 * is loaded when someone enters.
 */

export type PracticeAdapter = (config: InternalAxiosRequestConfig) => Promise<AxiosResponse>;

interface Practice {
  /** The chapter being played, for crash reports (see utils/errorReporter.ts) */
  chapter: string;
  /** Answers every API call from memory (see api/client.ts) */
  adapter: PracticeAdapter;
  /** What would be kept on the device: gone when practice ends */
  memory: Map<string, string>;
}

let practice: Practice | null = null;

export const isPractice = (): boolean => practice !== null;
export const practiceChapter = (): string | null => practice?.chapter ?? null;
export const practiceAdapter = (): PracticeAdapter | null => practice?.adapter ?? null;

/** Where practice keeps what the app would keep in localStorage; null outside practice. */
export const practiceMemory = (): Map<string, string> | null => practice?.memory ?? null;

/** Turns practice on (each time with an empty memory) or off. Only PracticeProvider calls this. */
export function setPractice(adapter: PracticeAdapter, chapter: string): void;
export function setPractice(off: null): void;
export function setPractice(adapter: PracticeAdapter | null, chapter = ''): void {
  practice = adapter && { chapter, adapter, memory: new Map() };
}

/** What every id in the practice family starts with. */
export const PRACTICE_ID = 'practice-';

/** After a reload in practice, the address can still name one of its goals, which is not a real one. */
export function dropPracticeLink(): void {
  if (window.location.search.includes(`=${PRACTICE_ID}`)) {
    window.history.replaceState(window.history.state, '', window.location.pathname);
  }
}
