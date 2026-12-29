import { describe, it, expect } from 'vitest';
import type { Season } from '../../types';
import {
  comingSeasons,
  runningSeason,
  seasonBaseName,
  seasonDay,
  seasonShortName,
  suggestedRamadan,
  upcomingRamadans,
} from '../seasons';

const season = (name: string, start_date: string, end_date: string): Season => ({ id: name, name, start_date, end_date });

const ramadan27 = season('Ramadan 2027', '2027-02-08', '2027-03-08');
const ramadan28 = season('Ramadan 2028', '2028-01-28', '2028-02-25');
const summer = season('Summer break', '2027-06-20', '2027-08-31');

describe('season names', () => {
  it('drops a year at the end', () => {
    expect(seasonBaseName('Ramadan 2027')).toBe('Ramadan');
    expect(seasonBaseName('Summer break')).toBe('Summer break');
    expect(seasonBaseName('2027')).toBe('2027');
  });

  it('keeps the year when another season has the same name', () => {
    expect(seasonShortName(ramadan27, [ramadan27, summer])).toBe('Ramadan');
    expect(seasonShortName(ramadan27, [ramadan27, ramadan28])).toBe('Ramadan 2027');
  });
});

describe('which seasons', () => {
  const all = [ramadan28, summer, ramadan27];

  it('finds the one running on a day, both ends included', () => {
    expect(runningSeason(all, '2027-02-08')).toBe(ramadan27);
    expect(runningSeason(all, '2027-03-08')).toBe(ramadan27);
    expect(runningSeason(all, '2027-03-09')).toBeNull();
  });

  it('offers current and coming ones, soonest first, three at most', () => {
    expect(comingSeasons(all, '2027-03-08')).toEqual([ramadan27, summer, ramadan28]);
    expect(comingSeasons(all, '2027-03-09')).toEqual([summer, ramadan28]);
    const more = [...all, season('A', '2029-01-01', '2029-01-02'), season('B', '2030-01-01', '2030-01-02')];
    expect(comingSeasons(more, '2027-01-01')).toHaveLength(3);
  });

  it('counts the day of a season', () => {
    expect(seasonDay(ramadan27, '2027-02-10')).toEqual({ day: 3, length: 29 });
  });
});

describe('Ramadan from the Umm al-Qura calendar', () => {
  it('works out the coming ones', () => {
    expect(upcomingRamadans('2026-12-29').slice(0, 2)).toEqual([
      { name: 'Ramadan 2027', start_date: '2027-02-08', end_date: '2027-03-08' },
      { name: 'Ramadan 2028', start_date: '2028-01-28', end_date: '2028-02-25' },
    ]);
  });

  it('includes one that is under way', () => {
    expect(upcomingRamadans('2027-03-08')[0].name).toBe('Ramadan 2027');
    expect(upcomingRamadans('2027-03-09')[0].name).toBe('Ramadan 2028');
  });

  it('names both Ramadans that start in 2030 apart', () => {
    const [first, second] = upcomingRamadans('2029-12-01');
    expect(first).toMatchObject({ name: 'Ramadan 2030', start_date: '2030-01-05' });
    expect(second).toMatchObject({ name: 'Ramadan 2031', start_date: '2030-12-26' });
  });

  it('suggests the next one the group has not added, even with its dates shifted', () => {
    expect(suggestedRamadan('2026-12-29', [])?.name).toBe('Ramadan 2027');
    const shifted = season('Ramadan', '2027-02-09', '2027-03-09');
    expect(suggestedRamadan('2026-12-29', [shifted])?.name).toBe('Ramadan 2028');
    expect(suggestedRamadan('2026-12-29', [ramadan27, ramadan28])).toBeNull();
  });

  it('is not thrown off by another season over the same days', () => {
    const break27 = season('Spring term', '2027-02-01', '2027-03-31');
    expect(suggestedRamadan('2026-12-29', [break27])?.name).toBe('Ramadan 2027');
  });
});
