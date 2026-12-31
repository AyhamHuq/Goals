import { createContext, useContext } from 'react';

export interface PracticeStageControls {
  /** Where the tour puts its own layer: beside the app, and never hidden behind a sheet */
  host: HTMLElement | null;
  /**
   * What Tab can reach besides the layer above while no sheet is open: the part the tour points at,
   * or null for nothing. 'page' is everything, for practice without a tour card.
   */
  setReach: (reach: HTMLElement | null | 'page') => void;
}

export const PracticeStageContext = createContext<PracticeStageControls>({ host: null, setReach: () => {} });
export const usePracticeStage = () => useContext(PracticeStageContext);

/** Height of the practice bar. Pages and dialogs start below it, through --app-top. */
export const PRACTICE_BAR_HEIGHT = 44;

/** The MUI sheet, dialog or menu on top, or null. One that is closing has its aria-hidden set. */
export function topModal(): HTMLElement | null {
  const open = document.querySelectorAll<HTMLElement>('.MuiModal-root:not([aria-hidden="true"])');
  return open[open.length - 1] ?? null;
}

/** Closes the sheet on top the way the member would, so it can still ask about unsaved changes. */
export function closeTopModal(): void {
  const modal = topModal();
  const from = modal?.contains(document.activeElement) ? document.activeElement! : modal?.querySelector('[tabindex="-1"]');
  from?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
}
