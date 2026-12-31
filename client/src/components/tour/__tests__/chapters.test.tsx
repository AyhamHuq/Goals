import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { inside, setDesktop } from '../../../practice/__tests__/app';
import { watchNetwork } from '../../../practice/__tests__/helpers';
import { chapters } from '../registry';
import { findTarget } from '../targets';
import type { Chapter, TourStep } from '../types';
import { endTest, light, press, startChapter, startTest, stepShown, title } from './setup';

/*
 * Plays every chapter there is, on a phone and on a computer: doing each step, skipping each step,
 * and going back from each step. A new file in chapters/ is covered without a change here. A step
 * whose data-tour is no longer on the screen fails it.
 */

const { server, requests } = watchNetwork();
beforeAll(() => server.listen());
afterAll(() => server.close());
beforeEach(() => startTest(server));
afterEach(() => endTest(server));

const family = () => inside.practice.family!;

/** Nothing is pointed at that is not there, and the app under the card is sound. */
function expectSound(step: TourStep) {
  expect(light(), `"${step.title}" points at ${JSON.stringify(step.target)}, which is not on the screen`).toBe(step.target ? 'lit' : 'none');
  expect(document.body.textContent).not.toMatch(/NaN|undefined|Something went wrong/);
}

/** What the step asks for, by hand: its `how`, or tapping what is lit until the step is done. */
async function doStep(step: TourStep) {
  const reach = async (name: NonNullable<TourStep['target']>) => {
    let el: HTMLElement | null = null;
    await waitFor(() => expect((el = findTarget(name, family())), `"${step.title}" needs ${JSON.stringify(name)}`).not.toBeNull());
    return el!;
  };
  for (const action of step.how ?? []) {
    if ('click' in action) {
      await userEvent.click(await reach(action.click));
    } else {
      const field = await reach(action.fill);
      const input = field.matches('input, textarea, select') ? field : field.querySelector('input, textarea, select')!;
      fireEvent.change(input, { target: { value: action.with } });
    }
  }
  if (step.how) return;
  for (let tap = 0; tap < 4 && title() === step.title; tap++) {
    await userEvent.click(await reach(step.ring ?? step.target!));
    await waitFor(() => expect(title()).not.toBe(step.title), { timeout: 700 }).catch(() => {});
  }
}

async function forward(step: TourStep, how: 'do' | 'skip') {
  if (step.do && how === 'do') return doStep(step);
  await press(step.do ? 'Skip this step' : 'Next');
}

/** The ending has the chapter's own words and at least one way on. */
async function ended(chapter: Chapter) {
  await stepShown(chapter.ending.title);
  expect(screen.getByRole('button', { name: 'All chapters' })).toBeInTheDocument();
}

it('has chapters, each with its own place, id and name', () => {
  expect(chapters.length).toBeGreaterThan(0);
  for (const key of ['order', 'id', 'name'] as const) {
    expect(new Set(chapters.map((c) => c[key])).size).toBe(chapters.length);
  }
  // What the server takes as `practice` in a crash report (server/src/routes/clientErrors.ts)
  for (const { id } of chapters) expect(id).toMatch(/^[a-z0-9-]{1,40}$/);
});

describe.each([['phone', false], ['computer', true]])('on a %s', (_, desktop) => {
  describe.each(chapters.map((c) => [c.name, c] as const))('%s', (_name, chapter) => {
    it.each(['do', 'skip'] as const)('%s every step', async (how) => {
      setDesktop(desktop);
      await startChapter(chapter, requests);
      for (const step of chapter.steps) {
        await stepShown(step.title);
        expectSound(step);
        await forward(step, how);
      }
      await ended(chapter);
      expect(requests).toEqual([]);
    }, 60_000);

    it('back from every step lands on one that works', async () => {
      setDesktop(desktop);
      await startChapter(chapter, requests);
      const titles = chapter.steps.map((s) => s.title);
      for (const [i, step] of chapter.steps.entries()) {
        await stepShown(step.title);
        if (i > 0) {
          await press('Back');
          await waitFor(() => expect(titles.indexOf(title()!)).toBeLessThan(i));
          // and on from there, by the button, to where we were
          for (let hops = 0; titles.indexOf(title()!) < i; hops++) {
            expect(hops, `stuck on "${title()}"`).toBeLessThan(titles.length);
            const at = titles.indexOf(title()!);
            await stepShown(titles[at]);
            expectSound(chapter.steps[at]);
            await press(/^(Next|Skip this step)$/);
            await waitFor(() => expect(title()).not.toBe(titles[at]), { timeout: 4000 });
          }
          await stepShown(step.title);
        }
        await forward(step, 'do');
      }
      await ended(chapter);
      expect(requests).toEqual([]);
    }, 90_000);
  });
});
