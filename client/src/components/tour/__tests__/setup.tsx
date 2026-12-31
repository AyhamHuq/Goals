import { expect, vi } from 'vitest';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SetupServer } from 'msw/node';
import { isPractice } from '../../../practice/practiceMode';
import { enterPractice, inside, renderSignedIn, serveRealAccount, setDesktop, TODAY } from '../../../practice/__tests__/app';
import { setToday } from '../../../practice/__tests__/helpers';
import type { Chapter } from '../types';

export function startTest(server: SetupServer) {
  setToday(TODAY);
  setDesktop(false);
  window.history.replaceState(null, '', '/tour');
  window.scrollTo = vi.fn() as typeof window.scrollTo;
  serveRealAccount(server);
}

export async function endTest(server: SetupServer) {
  if (isPractice()) await act(() => inside.practice.leave());
  cleanup();
  server.resetHandlers();
  localStorage.clear();
  vi.useRealTimers();
}

export const card = () => screen.getByRole('group', { name: 'Tour' });
/** The step on the card, and whether it found what it points at */
export const title = () => within(card()).getByRole('heading').textContent;
export const light = () => card().dataset.light;
export const press = (name: string | RegExp) => userEvent.click(within(card()).getByRole('button', { name }));

/** Waits for a step to be on the card and settled. */
export async function stepShown(name: string) {
  await waitFor(() => expect(title()).toBe(name), { timeout: 4000 });
  await waitFor(() => expect(light()).not.toBe('looking'), { timeout: 4000 });
}

/** The real tour page, then the chapter's first step. */
export async function startChapter(chapter: Chapter, requests: string[] = []) {
  await renderSignedIn();
  await screen.findByRole('heading', { name: 'Take the tour' }, { timeout: 4000 });
  await enterChapter(chapter, requests);
}

export async function enterChapter(chapter: Chapter, requests: string[] = []) {
  await import('../TourOverlay');
  requests.length = 0;
  await enterPractice(chapter.id, chapter.path);
  await stepShown(chapter.steps[0].title);
}
