import { describe, it, expect, afterEach, vi } from 'vitest';
import { newMonthKey, readDismissal, welcomeBackKey, writeDismissal } from '../dismissals';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('dismissals', () => {
  it('remembers what a screen was dismissed for, per member', () => {
    expect(readDismissal(welcomeBackKey('u1'))).toBeNull();
    writeDismissal(welcomeBackKey('u1'), '2026-12-10');
    expect(readDismissal(welcomeBackKey('u1'))).toBe('2026-12-10');
    expect(readDismissal(welcomeBackKey('u2'))).toBeNull();
    expect(newMonthKey('u1')).not.toBe(welcomeBackKey('u1'));
  });

  it('survives storage that throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    expect(readDismissal('k')).toBeNull();
    expect(() => writeDismissal('k', 'v')).not.toThrow();
  });
});
