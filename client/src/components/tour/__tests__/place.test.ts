import { describe, expect, it } from 'vitest';
import { clip, placeCard } from '../place';

const phone = { left: 0, top: 44, right: 360, bottom: 740 };
const desktop = { left: 0, top: 44, right: 1280, bottom: 800 };
const card = { width: 320, height: 180 };
const overlaps = (at: { left: number; top: number }, t: { left: number; top: number; right: number; bottom: number }) =>
  at.left < t.right && at.left + card.width > t.left && at.top < t.bottom && at.top + card.height > t.top;
const inside = (at: { left: number; top: number }, v: typeof phone) =>
  at.left >= v.left && at.top >= v.top && at.left + card.width <= v.right && at.top + card.height <= v.bottom;

describe('where the card goes', () => {
  it('under what it points at, or over it when there is no room under', () => {
    const under = placeCard({ left: 20, top: 100, right: 340, bottom: 260 }, card, phone);
    expect(under.top).toBe(276);
    const over = placeCard({ left: 20, top: 600, right: 340, bottom: 652 }, card, phone);
    expect(over.top).toBe(600 - 16 - 180);
  });

  it('over a sheet, which reaches the bottom of the screen', () => {
    const sheet = { left: 0, top: 300, right: 360, bottom: 740 };
    expect(placeCard(sheet, card, phone).top).toBe(300 - 16 - 180);
  });

  it('beside a tall dialog on a computer', () => {
    const dialog = { left: 418, top: 150, right: 862, bottom: 690 };
    const at = placeCard(dialog, { width: 380, height: 180 }, desktop);
    expect(at.left).toBeGreaterThanOrEqual(862);
    expect(at.left + 380).toBeLessThanOrEqual(1280);
  });

  it('stays on screen whatever it points at, and off it when it can', () => {
    for (const view of [phone, desktop]) {
      for (let top = 44; top < view.bottom - 40; top += 37) {
        for (const height of [30, 120, 400, 2000]) {
          const target = clip({ left: 20, top, right: 340, bottom: top + height }, view);
          const at = placeCard(target, card, view);
          expect(inside(at, view)).toBe(true);
          const room = Math.max(view.bottom - target.bottom, target.top - view.top);
          if (room >= 180 + 32) expect(overlaps(at, target)).toBe(false);
        }
      }
    }
  });

  it('in the middle without a target', () => {
    const at = placeCard(null, card, phone);
    expect(at.left).toBe(20);
    expect(Math.abs(at.top + 90 - 392)).toBeLessThanOrEqual(1);
  });

  it('at the top of a screen too small for both, so a sheet keeps its button', () => {
    const at = placeCard({ left: 0, top: 60, right: 360, bottom: 740 }, card, phone);
    expect(at.top).toBe(52);
  });
});
