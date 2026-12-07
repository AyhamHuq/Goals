import { describe, it, expect } from 'vitest';
import { amountText, unitFor } from '../units';

// Same rules as the server's notification composer (server/src/services/notifications/composer.ts)
describe('unitFor', () => {
  it('uses the singular for one and the plural otherwise', () => {
    expect(unitFor(1, 'lectures')).toBe('lecture');
    expect(unitFor(12, 'lectures')).toBe('lectures');
    expect(unitFor(1, 'page')).toBe('page');
    expect(unitFor(3, 'page')).toBe('pages');
    expect(unitFor(0.5, 'pages')).toBe('pages');
    expect(unitFor(2, 'box')).toBe('boxes');
  });

  it('leaves abbreviations and invariant units alone', () => {
    expect(unitFor(1, 'lbs')).toBe('lbs');
    expect(unitFor(1, 'km')).toBe('km');
    expect(unitFor(1, 'juz')).toBe('juz');
    expect(unitFor(1, 'glass')).toBe('glass');
  });
});

describe('amountText', () => {
  it('reads "1 lecture", "8 minutes", "2.5 hours"', () => {
    expect(amountText(1, 'lectures')).toBe('1 lecture');
    expect(amountText(8, 'minutes')).toBe('8 minutes');
    expect(amountText(2.5, 'hours')).toBe('2.5 hours');
  });
});
