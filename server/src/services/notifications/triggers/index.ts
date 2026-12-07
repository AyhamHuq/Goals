import type { Trigger } from '../types';

/**
 * Every scheduled trigger the planner runs, in order. Each trigger lives in its own file in this
 * folder and is added here with one import and one entry.
 */
export const triggers: readonly Trigger[] = [];
