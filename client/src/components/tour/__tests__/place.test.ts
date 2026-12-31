import { describe, expect, it } from 'vitest';
import { clip, placeCard, whole } from '../place';

const phone = { left: 0, top: 44, right: 360, bottom: 740 };
const desktop = { left: 0, top: 44, right: 1280, bottom: 800 };
const card = { width: 320, height: 180 };
const overlaps = (at: { left: number; top: number }, t: { left: number; top: number; right: number; bottom: number }) =>
  at.left < t.right && at.left + card.width > t.left && at.top < t.bottom && at.top + card.height > t.top;
const inside = (at: { left: number; top: number }, v: typeof phone) =>
  at.left >= v.left && at.top >= v.top && at.left + card.width <= v.right && at.top + card.height <= v.bottom;

describe('what gets a ring', () => {
  const sheet = { left: 0, top: 210, right: 360, bottom: 450 };
  const button = (top: number) => ({ left: 20, top, right: 340, bottom: top + 52 });

  it('a button that can be seen', () => {
    expect(whole(button(380), sheet)).toEqual(button(380));
    expect(whole(button(398.5), sheet)).toEqual(button(398.5)); // half a pixel over is rounding
  });

  it('not one scrolled out of view, or partly: the ring round what is left of it looks like a stray line', () => {
    for (const top of [700, 449, 440, 430, 410, 200, 150]) expect(whole(button(top), sheet)).toBeNull();
    expect(whole({ left: 0, top: 300, right: 0, bottom: 300 }, sheet)).toBeNull();
  });
});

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

  it('at the side of the screen when a wide dialog leaves too little room, over as little of it as it can', () => {
    const tall = { width: 380, height: 180 };
    for (const [left, right] of [[360, 920], [180, 1100]]) {
      expect(placeCard({ left, top: 76, right, bottom: 768 }, tall, desktop)).toEqual({ left: 8, top: 800 - 180 - 8 });
    }
    // A panel on the left leaves more room on the right
    expect(placeCard({ left: 100, top: 60, right: 900, bottom: 790 }, tall, desktop).left).toBe(1280 - 380 - 8);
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

  it('off the control to use, when it has to lie over what is around that', () => {
    const plan = { left: 20, top: 200, right: 340, bottom: 660 };
    const slider = (top: number) => ({ left: 20, top, right: 340, bottom: top + 60 });
    expect(placeCard(plan, card, phone).top).toBe(740 - 180 - 8);
    expect(placeCard(plan, card, phone, slider(560)).top).toBe(52);
    // Also once it is scrolled out under the edge, so that the card does not jump about
    expect(placeCard(plan, card, phone, slider(735)).top).toBe(52);
    expect(placeCard(plan, card, phone, slider(210)).top).toBe(740 - 180 - 8);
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
