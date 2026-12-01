import { addDays, appHour, appToday, daysBetween, monthStart } from '../appClock';

jest.mock('../../config', () => ({ config: { timezone: 'America/New_York' } }));

describe('appClock', () => {
  it('appToday uses the app timezone, not UTC', () => {
    // 02:30 UTC on Dec 2 is still the evening of Dec 1 in New York
    expect(appToday(new Date('2026-12-02T02:30:00Z'))).toBe('2026-12-01');
    expect(appToday(new Date('2026-12-02T12:00:00Z'))).toBe('2026-12-02');
  });

  it('appHour is the hour on the group clock (0-23)', () => {
    expect(appHour(new Date('2026-12-02T02:30:00Z'))).toBe(21);
    expect(appHour(new Date('2026-12-02T05:00:00Z'))).toBe(0);
  });

  it('addDays moves a YYYY-MM-DD date across month boundaries', () => {
    expect(addDays('2026-12-01', -1)).toBe('2026-11-30');
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
  });

  it('daysBetween counts whole days', () => {
    expect(daysBetween('2026-11-01', '2026-11-17')).toBe(16);
    expect(daysBetween('2026-11-17', '2026-11-17')).toBe(0);
  });

  it('monthStart gives the first of the month, optionally n months back', () => {
    expect(monthStart('2026-12-15')).toBe('2026-12-01');
    expect(monthStart('2026-12-15', 1)).toBe('2026-11-01');
    expect(monthStart('2026-02-10', 2)).toBe('2025-12-01');
  });
});
