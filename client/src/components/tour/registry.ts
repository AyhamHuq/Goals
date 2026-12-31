import type { Chapter } from './types';

const files = import.meta.glob<Chapter>('./chapters/*.ts', { eager: true, import: 'default' });

/** Every chapter there is a file for, in order. */
export const chapters: Chapter[] = Object.values(files).sort((a, b) => a.order - b.order);
