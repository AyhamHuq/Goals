/** A box on the screen, in CSS pixels. */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Between the card and what it points at */
export const GAP = 16;
/** Between the card and the edge of the screen */
export const EDGE = 8;

/** The part of `box` that is inside `view`. */
export function clip(box: Box, view: Box): Box {
  const top = Math.min(Math.max(box.top, view.top), view.bottom);
  const left = Math.min(Math.max(box.left, view.left), view.right);
  return { left, top, right: Math.max(left, Math.min(box.right, view.right)), bottom: Math.max(top, Math.min(box.bottom, view.bottom)) };
}

/**
 * What to ring: `box`, or null when some of it is out of `view`. The rest of a button scrolled off
 * the edge of a sheet can be a few pixels high, and a ring round that looks like a stray line.
 */
export function whole(box: Box, view: Box): Box | null {
  const over = Math.max(view.left - box.left, view.top - box.top, box.right - view.right, box.bottom - view.bottom);
  return over <= 1 && box.bottom > box.top ? box : null;
}

const between = (n: number, low: number, high: number) => Math.max(low, Math.min(n, Math.max(low, high)));

/**
 * Where the card goes: under what it points at, else over it, else beside it. When none fits it lies
 * over the end of the target that matters least: a sheet's button is at its bottom, so there it is
 * the top; on a page it is the bottom, unless `ring`, what the member is to use, is there. On a wide
 * screen it also moves to the side where it covers less, away from the buttons of a dialog. In the
 * middle without a target.
 */
export function placeCard(target: Box | null, card: { width: number; height: number }, view: Box, ring: Box | null = null): { left: number; top: number } {
  const maxLeft = view.right - card.width - EDGE;
  const maxTop = view.bottom - card.height - EDGE;
  const middle = Math.round((view.left + view.right - card.width) / 2);
  if (!target) {
    return { left: middle, top: Math.round(between((view.top + view.bottom - card.height) / 2, view.top + EDGE, maxTop)) };
  }
  const wide = view.right - view.left >= card.width * 2;
  const left = Math.round(wide ? between(target.left, view.left + EDGE, maxLeft) : middle);
  if (target.bottom + GAP <= maxTop) return { left, top: Math.round(target.bottom + GAP) };
  if (target.top - GAP - card.height >= view.top + EDGE) return { left, top: Math.round(target.top - GAP - card.height) };
  const beside = Math.round(between(target.top, view.top + EDGE, maxTop));
  if (target.right + GAP <= maxLeft) return { left: Math.round(target.right + GAP), top: beside };
  if (target.left - GAP - card.width >= view.left + EDGE) return { left: Math.round(target.left - GAP - card.width), top: beside };
  const atBottom = target.bottom >= view.bottom - 1 && target.top <= view.top + GAP + EDGE;
  const onRing = !!ring && ring.bottom > maxTop && ring.top >= view.top + EDGE + card.height;
  if (!wide) return { left, top: atBottom || onRing ? view.top + EDGE : maxTop };
  const overLeft = view.left + EDGE + card.width - target.left;
  const overRight = target.right - maxLeft;
  return { left: overLeft <= overRight ? view.left + EDGE : maxLeft, top: maxTop };
}
