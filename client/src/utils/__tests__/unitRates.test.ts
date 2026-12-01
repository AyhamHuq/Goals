import { describe, it, expect } from 'vitest';
import type { CategoryUnit } from '../../types';
import {
  fmtRate,
  mainRateFromToBase,
  newUnitHint,
  parsePositive,
  prefersFlipped,
  rateAgainst,
  toBaseFromMainRate,
  toBaseFromReference,
} from '../unitRates';

const unit = (name: string, to_base: number | null, is_main = false): CategoryUnit => ({
  id: name,
  name,
  to_base,
  is_main,
  sort_order: 0,
});

describe('parsePositive', () => {
  it('reads a positive number', () => {
    expect(parsePositive('10')).toBe(10);
    expect(parsePositive(' 0.5 ')).toBe(0.5);
  });

  it('is null for empty, zero, negative or non-numeric text', () => {
    expect(parsePositive('')).toBeNull();
    expect(parsePositive('0')).toBeNull();
    expect(parsePositive('-3')).toBeNull();
    expect(parsePositive('abc')).toBeNull();
    expect(parsePositive('Infinity')).toBeNull();
  });
});

describe('typing "1 X = n Y" against an existing unit', () => {
  it("is n times the other unit's rate", () => {
    // 1 hizb = 10 pages, pages is the main unit
    expect(toBaseFromReference(10, 1)).toBe(10);
    // 1 hizb = 0.5 juz, 1 juz = 20 pages
    expect(toBaseFromReference(0.5, 20)).toBe(10);
  });

  it('does not leak float noise', () => {
    expect(toBaseFromReference(0.1, 3)).toBe(0.3);
  });

  it('reads back as the number the person would type', () => {
    expect(rateAgainst(10, 1)).toBe(10);
    expect(rateAgainst(10, 20)).toBe(0.5);
  });
});

describe('rates against the main unit', () => {
  it('"1 lap = 25 meters" makes a meter 1/25 of a lap', () => {
    expect(toBaseFromMainRate(25, false)).toBe(0.04);
    expect(mainRateFromToBase(0.04, false)).toBe(25);
  });

  it('"1 juz = 20 pages" makes a juz 20 pages', () => {
    expect(toBaseFromMainRate(20, true)).toBe(20);
    expect(mainRateFromToBase(20, true)).toBe(20);
  });

  it('round-trips repeating fractions', () => {
    const toBase = toBaseFromMainRate(3, false); // 1 lecture = 3 hours (main is the lecture)
    expect(mainRateFromToBase(toBase, false)).toBe(3);
  });

  it('reads the bigger unit first when it is the other unit', () => {
    expect(prefersFlipped(20)).toBe(true);
    expect(prefersFlipped(0.04)).toBe(false);
    expect(prefersFlipped(null)).toBe(false);
  });
});

describe('fmtRate', () => {
  it('trims noise and trailing zeros', () => {
    expect(fmtRate(25.000000000000004)).toBe('25');
    expect(fmtRate(2.5)).toBe('2.5');
    expect(fmtRate(1 / 3)).toBe('0.333333');
  });
});

describe('newUnitHint', () => {
  const quran = [unit('pages', 1, true), unit('juz', 20)];

  it('relates the new unit to another unit that is not the one it was typed against', () => {
    expect(newUnitHint('hizb', 10, quran, 'pages')).toBe(
      'So 1 juz = 2 hizb. Logs in any of these units convert automatically.',
    );
  });

  it('says what converts when there is nothing else to relate to', () => {
    expect(newUnitHint('hizb', 10, [unit('pages', 1, true)], 'pages')).toBe(
      'Logs in hizb convert to pages automatically.',
    );
  });

  it('skips units that have no rate', () => {
    expect(newUnitHint('hizb', 10, [unit('pages', 1, true), unit('juz', null)], 'pages')).toBe(
      'Logs in hizb convert to pages automatically.',
    );
  });
});
