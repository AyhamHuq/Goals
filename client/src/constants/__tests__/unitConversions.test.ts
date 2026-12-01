import { describe, it, expect } from 'vitest';
import { convertUnit, convertibleUnits, rateLabel } from '../unitConversions';
import type { CategoryUnit } from '../../types';

const unit = (name: string, to_base: number | null, is_main = false, sort_order = 0): CategoryUnit => ({
  id: `u-${name}`,
  name,
  to_base,
  is_main,
  sort_order,
});

// Quran: pages is main, 1 juz = 20 pages, hizb has no rate yet
const QURAN = [unit('pages', 1, true, 0), unit('juz', 20, false, 1), unit('hizb', null, false, 2)];
// Fitness: minutes is main, 1 hour = 60 minutes
const FITNESS = [unit('minutes', 1, true, 0), unit('hours', 60, false, 1)];
// Swimming: laps is main, 1 meter = 0.04 laps
const SWIMMING = [unit('laps', 1, true, 0), unit('meters', 0.04, false, 1)];

describe('convertUnit', () => {
  it('converts pages to juz (120 pages = 6 juz)', () => {
    expect(convertUnit(120, 'pages', 'juz', QURAN)).toBeCloseTo(6);
  });

  it('converts juz to pages (3 juz = 60 pages)', () => {
    expect(convertUnit(3, 'juz', 'pages', QURAN)).toBeCloseTo(60);
  });

  it('converts between two non-main units', () => {
    const units = [unit('minutes', 1, true), unit('hours', 60), unit('lectures', 90)];
    expect(convertUnit(2, 'lectures', 'hours', units)).toBeCloseTo(3);
  });

  it('converts through approximate rates', () => {
    expect(convertUnit(100, 'meters', 'laps', SWIMMING)).toBeCloseTo(4);
  });

  it('converts minutes to hours and back', () => {
    expect(convertUnit(60, 'minutes', 'hours', FITNESS)).toBeCloseTo(1);
    expect(convertUnit(2, 'hours', 'minutes', FITNESS)).toBeCloseTo(120);
  });

  it('returns the value when from and to are the same unit', () => {
    expect(convertUnit(42, 'pages', 'pages', QURAN)).toBe(42);
    expect(convertUnit(42, 'widgets', 'widgets', [])).toBe(42);
  });

  it('matches unit names ignoring case', () => {
    expect(convertUnit(3, 'JUZ', 'Pages', QURAN)).toBeCloseTo(60);
  });

  it('returns the value unchanged without a unit list', () => {
    expect(convertUnit(10, 'widgets', 'thingies', undefined)).toBe(10);
    expect(convertUnit(10, 'widgets', 'thingies', [])).toBe(10);
  });

  it('returns the value unchanged when a unit is unknown', () => {
    expect(convertUnit(10, 'furlongs', 'pages', QURAN)).toBe(10);
  });

  it('returns the value unchanged when a unit has no rate', () => {
    expect(convertUnit(10, 'hizb', 'pages', QURAN)).toBe(10);
    expect(convertUnit(10, 'pages', 'hizb', QURAN)).toBe(10);
  });
});

describe('convertibleUnits', () => {
  it('lists the unit and every other unit with a rate, in list order', () => {
    expect(convertibleUnits('pages', QURAN)).toEqual(['pages', 'juz']);
    expect(convertibleUnits('juz', QURAN)).toEqual(['pages', 'juz']);
  });

  it('is empty for a unit with no rate, an unknown unit, or no list', () => {
    expect(convertibleUnits('hizb', QURAN)).toEqual([]);
    expect(convertibleUnits('furlongs', QURAN)).toEqual([]);
    expect(convertibleUnits('pages', undefined)).toEqual([]);
  });

  it('is just the unit itself when nothing else has a rate', () => {
    expect(convertibleUnits('pages', [unit('pages', 1, true), unit('hizb', null)])).toEqual(['pages']);
  });

  it('matches the unit ignoring case', () => {
    expect(convertibleUnits('PAGES', QURAN)).toEqual(['pages', 'juz']);
  });
});

describe('rateLabel', () => {
  it('phrases it as 1 bigger = n smaller, whichever order the units are given', () => {
    expect(rateLabel(QURAN[1], QURAN[0])).toBe('1 juz = 20 pages');
    expect(rateLabel(QURAN[0], QURAN[1])).toBe('1 juz = 20 pages');
    expect(rateLabel(FITNESS[1], FITNESS[0])).toBe('1 hours = 60 minutes');
  });

  it('works for a unit smaller than the main unit', () => {
    expect(rateLabel(SWIMMING[0], SWIMMING[1])).toBe('1 laps = 25 meters');
  });

  it('rounds awkward rates', () => {
    expect(rateLabel(unit('kg', 2.20462), unit('lbs', 1, true))).toBe('1 kg = 2.2 lbs');
    expect(rateLabel(unit('big', 1234.5), unit('small', 1, true))).toBe('1 big = 1235 small');
  });

  it('is null when either unit has no rate', () => {
    expect(rateLabel(QURAN[2], QURAN[0])).toBeNull();
    expect(rateLabel(QURAN[0], QURAN[2])).toBeNull();
  });
});
