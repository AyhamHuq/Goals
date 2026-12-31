import type { Family } from '../../practice/family';
import type { Action, Target } from './types';

/** Not one inside a sheet that is closing. */
const shown = (el: Element) => !el.closest('.MuiModal-root[aria-hidden="true"]');

/** The element a step means, or null while it is not on the screen. */
export function findTarget(target: Target | undefined, family: Family): HTMLElement | null {
  if (!target) return null;
  for (const one of Array.isArray(target) ? target : [target]) {
    const name = typeof one === 'string' ? one : one.name;
    const id = typeof one === 'string' ? null : one.of(family);
    const found = [...document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`)].find(
      (el) => shown(el) && (id === null || el.closest<HTMLElement>('[data-tour-id]')?.dataset.tourId === id),
    );
    if (found) return found;
  }
  return null;
}

let ours = false;
/** Is the click being handled now one the tour makes itself, for a skipped step? */
export const isOurClick = () => ours;

/** Does one action of a step for the member. */
export function act(action: Action, el: HTMLElement): void {
  if ('click' in action) {
    ours = true;
    try {
      el.click();
    } finally {
      ours = false;
    }
    return;
  }
  const field = el.matches('input, textarea, select') ? el : el.querySelector<HTMLElement>('input, textarea, select');
  if (!field) return;
  // Through the element's own setter, or React takes the value for its own and ignores the event
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')?.set?.call(field, action.with);
  field.dispatchEvent(new Event('input', { bubbles: true }));
  field.dispatchEvent(new Event('change', { bubbles: true }));
}
