const TABBABLE = 'a[href], button, input, select, textarea, summary, [tabindex], [contenteditable="true"]';

/** Radio buttons share one stop: the chosen one, or the first when none is. */
function isRadioStop(el: HTMLElement, among: HTMLElement[]): boolean {
  if (!(el instanceof HTMLInputElement) || el.type !== 'radio' || !el.name) return true;
  const group = among.filter((o): o is HTMLInputElement => o instanceof HTMLInputElement && o.type === 'radio' && o.name === el.name);
  return el === (group.find((o) => o.checked) ?? group[0]);
}

/** What Tab stops at inside `area`, in order. MUI's sentinels are not among them. */
function stopsIn(area: HTMLElement): HTMLElement[] {
  const found = [area, ...area.querySelectorAll<HTMLElement>(TABBABLE)].filter(
    (el) =>
      el.matches(TABBABLE) &&
      el.tabIndex >= 0 &&
      !el.matches(':disabled') &&
      !el.dataset.testid?.startsWith('sentinel') &&
      (el.checkVisibility?.({ visibilityProperty: true }) ?? true),
  );
  return found.filter((el) => isRadioStop(el, found));
}

/**
 * Moves focus on from one area to the next when Tab leaves it, in a circle; within an area the
 * browser does it. Returns whether it moved focus, so the caller can stop the key.
 */
export function tabAcross(areas: HTMLElement[], back: boolean): boolean {
  const at = document.activeElement;
  const here = areas.findIndex((area) => area.contains(at));
  if (here >= 0) {
    const side = back ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
    if (stopsIn(areas[here]).some((el) => el !== at && at!.compareDocumentPosition(el) & side && !(back && el.contains(at)))) return false;
  }
  const from = here < 0 ? (back ? 0 : -1) : here;
  for (let i = 1; i <= areas.length; i++) {
    const stops = stopsIn(areas[(from + (back ? -i : i) + areas.length * 2) % areas.length]);
    if (stops.length > 0) {
      stops[back ? stops.length - 1 : 0].focus();
      return true;
    }
  }
  return false;
}
