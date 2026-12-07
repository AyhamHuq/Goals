import { addDays, appHour, appToday, daysBetween, isValidTimeZone, monthStart, nextLocalHour } from '../appClock';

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

  it('appToday and appHour take a member’s own time zone', () => {
    const now = new Date('2026-12-02T02:30:00Z');
    expect(appToday(now, 'Asia/Kolkata')).toBe('2026-12-02'); // 08:00 there
    expect(appHour(now, 'Asia/Kolkata')).toBe(8);
    expect(appToday(now, 'America/Los_Angeles')).toBe('2026-12-01'); // 18:30 there
    expect(appHour(now, 'America/Los_Angeles')).toBe(18);
  });

  it('isValidTimeZone accepts IANA names only', () => {
    expect(isValidTimeZone('Europe/London')).toBe(true);
    expect(isValidTimeZone('Asia/Kathmandu')).toBe(true);
    expect(isValidTimeZone('Mars/Olympus')).toBe(false);
    expect(isValidTimeZone('')).toBe(false);
    expect(isValidTimeZone('x'.repeat(65))).toBe(false);
  });

  describe('nextLocalHour', () => {
    it('is the next time the clock in that zone reads hour:00', () => {
      // 23:30 in New York on Dec 1 → 07:00 on Dec 2 in New York = 12:00 UTC
      expect(nextLocalHour(new Date('2026-12-02T04:30:00Z'), 'America/New_York', 7)).toEqual(
        new Date('2026-12-02T12:00:00Z'),
      );
      // Already past 07:00 today → tomorrow
      expect(nextLocalHour(new Date('2026-12-02T13:00:00Z'), 'America/New_York', 7)).toEqual(
        new Date('2026-12-03T12:00:00Z'),
      );
    });

    it('handles zones with half-hour and 45-minute offsets', () => {
      // Kolkata is UTC+5:30, so 07:00 there is 01:30 UTC
      expect(nextLocalHour(new Date('2026-12-01T20:00:00Z'), 'Asia/Kolkata', 7)).toEqual(
        new Date('2026-12-02T01:30:00Z'),
      );
      // Kathmandu is UTC+5:45
      expect(nextLocalHour(new Date('2026-12-01T20:00:00Z'), 'Asia/Kathmandu', 7)).toEqual(
        new Date('2026-12-02T01:15:00Z'),
      );
    });

    it('crosses a daylight saving change', () => {
      // US clocks go back on Nov 1, 2026: 07:00 EST that morning is 12:00 UTC
      expect(nextLocalHour(new Date('2026-11-01T03:00:00Z'), 'America/New_York', 7)).toEqual(
        new Date('2026-11-01T12:00:00Z'),
      );
    });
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
