import { expect, it } from 'vitest';
import { chapters } from '../registry';

it('has chapters, each with its own place, id and name', () => {
  expect(chapters.length).toBeGreaterThan(0);
  for (const key of ['order', 'id', 'name'] as const) {
    expect(new Set(chapters.map((c) => c[key])).size).toBe(chapters.length);
  }
  // What the server takes as `practice` in a crash report (server/src/routes/clientErrors.ts)
  for (const { id } of chapters) expect(id).toMatch(/^[a-z0-9-]{1,40}$/);
});
