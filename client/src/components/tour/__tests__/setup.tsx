import { expect, vi } from 'vitest';
import { act, cleanup, fireEvent, waitFor } from '@testing-library/react';
import type { SetupServer } from 'msw/node';
import { isPractice } from '../../../practice/practiceMode';
import { bodyEnded, enterPractice, inside, renderSignedIn, serveRealAccount, setDesktop, TODAY } from '../../../practice/__tests__/app';
import { setToday } from '../../../practice/__tests__/helpers';
import type { Chapter } from '../types';

/**
 * jsdom has no frames to paint but offers 60 a second, and the tour looks at the page on each. That is
 * nothing to a browser and a third of a test's work in jsdom, so here it looks less often.
 */
const FRAME = 40;

export function startTest(server: SetupServer) {
  vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => window.setTimeout(() => frame(performance.now()), FRAME));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => window.clearTimeout(id));
  setToday(TODAY);
  setDesktop(false);
  window.history.replaceState(null, '', '/tour');
  window.scrollTo = vi.fn() as typeof window.scrollTo;
  serveRealAccount(server);
}

export async function endTest(server: SetupServer) {
  if (isPractice()) await act(() => inside.practice.leave());
  cleanup();
  await bodyEnded();
  server.resetHandlers();
  localStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
}

/*
 * Found by selector, not getByRole: that works out the accessible name of everything on the screen,
 * which in jsdom takes most of a second, and waitFor does it again and again. These look at the same
 * things (role, label or text, not hidden, not disabled), for buttons and links that are named by
 * their aria-label or their own text.
 */
const shown = (el: Element) => !el.closest('[aria-hidden="true"], [hidden]');

export function card(): HTMLElement {
  const found = [...document.querySelectorAll<HTMLElement>('[role="group"][aria-label="Tour"]')].filter(shown);
  if (found.length !== 1) throw new Error(`${found.length} tour cards on the screen`);
  return found[0];
}

const nameOf = (el: Element) => (el.getAttribute('aria-label') ?? el.textContent ?? '').trim();
/** The one button or link with this name, in `area`; null when there is none. */
export function queryButton(name: string | RegExp, area: ParentNode = document): HTMLElement | null {
  const found = [...area.querySelectorAll<HTMLElement>('button, a[href], [role="button"]')].filter(
    (el) => shown(el) && !el.matches(':disabled') && (typeof name === 'string' ? nameOf(el) === name : name.test(nameOf(el))),
  );
  if (found.length > 1) throw new Error(`${found.length} buttons named ${name}`);
  return found[0] ?? null;
}
export function button(name: string | RegExp, area?: ParentNode): HTMLElement {
  const found = queryButton(name, area);
  if (!found) throw new Error(`No button named ${name}`);
  return found;
}

/** The step on the card, and whether it found what it points at */
export const title = () => card().querySelector('h2')!.textContent;
export const light = () => card().dataset.light;
/** A button on the card. Only the click, which is quicker than a whole mouse moving there and pressing. */
export async function press(name: string | RegExp) {
  fireEvent.click(button(name, card()));
}

/** Waits for a step to be on the card and settled. */
export async function stepShown(name: string) {
  await waitFor(() => expect(title()).toBe(name));
  await waitFor(() => expect(light()).not.toBe('looking'));
}

/** Waits for the list of chapters. */
export const tourPage = () => waitFor(() => expect(document.querySelector('h1')).toHaveTextContent(/^Take the tour$/));

/** The real tour page, then the chapter's first step. */
export async function startChapter(chapter: Chapter, requests: string[] = []) {
  await renderSignedIn();
  await tourPage();
  await enterChapter(chapter, requests);
}

export async function enterChapter(chapter: Chapter, requests: string[] = []) {
  await import('../TourOverlay');
  requests.length = 0;
  await enterPractice(chapter.id, chapter.path);
  await stepShown(chapter.steps[0].title);
}
