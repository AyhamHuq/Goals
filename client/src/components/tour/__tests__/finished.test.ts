import { afterEach, expect, it, vi } from 'vitest';
import { markFinished, readFinished } from '../finished';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

it('remembers chapters per member', () => {
  markFinished('a', 'basics');
  markFinished('a', 'logging');
  markFinished('a', 'basics');
  expect(readFinished('a')).toEqual(['basics', 'logging']);
  expect(readFinished('b')).toEqual([]);
});

it('copes with storage that is blocked or holds something else', () => {
  localStorage.setItem('goals.tour.finished.a', '{"no":');
  expect(readFinished('a')).toEqual([]);
  localStorage.setItem('goals.tour.finished.a', '{"no":1}');
  expect(readFinished('a')).toEqual([]);
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  expect(() => markFinished('a', 'basics')).not.toThrow();
});
