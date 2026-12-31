import type { Family } from '../../practice/family';
import type { PracticeEvent } from '../../practice/store';

/*
 * A chapter is data: what each step says, what it points at and what finishes it. How to write one:
 * docs/development.md, "Adding a tour chapter".
 */

/** The name in a data-tour attribute, or that name on (or inside) the element with this data-tour-id. */
export type TargetName = string | { name: string; of: (family: Family) => string };

/**
 * What a step points at. With several, the first one on the screen: list what comes last first, e.g.
 * a row in a menu before the button that opens the menu.
 */
export type Target = TargetName | TargetName[];

/** What finishes a step the member does. */
export type Done =
  /** The practice family reports it (practice/store.ts, PracticeEvent), done by the member */
  | { event: PracticeEvent['type']; if?: (event: PracticeEvent, family: Family) => boolean }
  /** Something comes on the screen, or goes from it */
  | { shows: Target }
  | { hides: Target }
  /** A page opens */
  | { at: string }
  /** A control was used: for what stays on the page, like a slider or a unit */
  | { used: Target };

/** One thing to do for a step that takes more than tapping its target. */
export type Action = { click: Target } | { fill: Target; with: string };

export interface TourStep {
  title: string;
  text: string;
  /** Lit while the rest is dimmed. Without one the step is about the whole app */
  target?: Target;
  /** A part of the target to ring, such as the button to press at the end */
  ring?: Target;
  /**
   * A sheet, dialog or view that must be open, which an earlier step opened. If the member closes
   * it the tour goes back to that step. A step without it starts with every sheet closed.
   */
  needs?: Target;
  /** The page from this step on; the chapter's own until then */
  path?: string;
  /** The member does this step, and this finishes it. Without it the step only explains */
  do?: Done;
  /** How it is done when tapping `ring` (or else `target`) is not all of it: for the tests and for skipping */
  how?: Action[];
  /**
   * Skipping does the step for the member when the next one needs what it opens. Set this when a
   * later step needs what it changes instead, e.g. the goal it creates.
   */
  skipDoesIt?: boolean;
}

export interface Chapter {
  /** Its place among the chapters, from 1 */
  order: number;
  /** The same as its file's name, and its scenario's in practice/scenarios */
  id: string;
  name: string;
  line: string;
  /** A longer line, for when the tour page puts it first */
  intro?: string;
  /** The page it starts on; Today unless given */
  path?: string;
  steps: TourStep[];
  ending: { title: string; text: string };
}
