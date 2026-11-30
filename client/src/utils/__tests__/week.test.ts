import { describe, it, expect } from 'vitest';
import { weekDays, monthGrid } from '../week';

describe('weekDays', () => {
  it('returns Sunday to Saturday around the selected day', () => {
    const days = weekDays('2026-11-17', '2026-11-17');
    expect(days.map((d) => d.date)).toEqual([
      '2026-11-15', '2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21',
    ]);
    expect(days.map((d) => d.letter).join('')).toBe('SMTWTFS');
    expect(days[2]).toMatchObject({ num: 17, isSelected: true, isToday: true, isFuture: false });
  });

  it('marks days after today as future', () => {
    const days = weekDays('2026-11-17', '2026-11-17');
    expect(days.filter((d) => d.isFuture).map((d) => d.num)).toEqual([18, 19, 20, 21]);
  });

  it('crosses month boundaries', () => {
    const days = weekDays('2026-12-01', '2026-12-10');
    expect(days[0].date).toBe('2026-11-29');
    expect(days[6].date).toBe('2026-12-05');
  });

  it('gives each day an accessible label', () => {
    expect(weekDays('2026-11-17', '2026-11-17')[2].label).toBe('Tuesday, November 17');
  });
});

describe('monthGrid', () => {
  it('pads the first week so day 1 falls on its weekday', () => {
    const grid = monthGrid('2026-10'); // 1 Oct 2026 is a Thursday
    expect(grid.slice(0, 5)).toEqual([null, null, null, null, '2026-10-01']);
    expect(grid.filter(Boolean)).toHaveLength(31);
    expect(grid[grid.length - 1]).toBe('2026-10-31');
  });
});
