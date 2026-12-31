import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { inside, it, setDesktop } from '../../../practice/__tests__/app';
import { watchNetwork } from '../../../practice/__tests__/helpers';
import { chapters } from '../registry';
import { findTarget } from '../targets';
import type { Chapter, TourStep } from '../types';
import { button, card, endTest, light, press, startChapter, startTest, stepShown, title } from './setup';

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
      // A browser sends both for a list, and React listens to the second
      (input.matches('select') ? fireEvent.change : fireEvent.input)(input, { target: { value: action.with } });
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
  expect(button('All chapters', card())).toBeInTheDocument();
}

/** How many steps one test goes back from */
const BACK_FROM = 5;

/**
 * Plays every chapter there is on one kind of screen: doing each step, skipping each step (on a
 * phone), and going back from each step. A step whose data-tour is no longer on the screen fails it.
 *
 * Each test file runs in a process of its own, so the chapters are dealt out over a few of them
 * (play.phone.1.test.tsx and so on). A new file in chapters/ goes to one without a change here.
 */
export function playChapters({ on, part, of }: { on: 'phone' | 'computer'; part: number; of: number }) {
  const { server, requests } = watchNetwork();
  beforeAll(() => server.listen());
  afterAll(() => server.close());
  beforeEach(() => {
    startTest(server);
    setDesktop(on === 'computer');
  });
  afterEach(() => endTest(server));

  const mine = chapters.filter((_, i) => i % of === part - 1);
  if (mine.length === 0) test.skip('no chapter for this part yet');

  describe.each(mine.map((c) => [c.name, c] as const))(`%s on a ${on}`, (_name, chapter) => {
    // Skipping goes the same way on both screens; what a member does by hand does not
    it.each(on === 'phone' ? (['do', 'skip'] as const) : (['do'] as const))('%s every step', async (how) => {
      await startChapter(chapter, requests);
      for (const step of chapter.steps) {
        await stepShown(step.title);
        expectSound(step);
        await forward(step, how);
      }
      await ended(chapter);
      expect(requests).toEqual([]);
    });

    // A few steps to a test: Back can lead to the start of the chapter, and then it is a long way here again
    const firsts = chapter.steps.map((_, i) => i).filter((i) => i % BACK_FROM === 1);
    it.each(firsts)('back from step %i, counted from 0, and those after it lands on one that works', async (first) => {
      await startChapter(chapter, requests);
      const titles = chapter.steps.map((s) => s.title);
      for (const [i, step] of chapter.steps.entries()) {
        await stepShown(step.title);
        if (i === first + BACK_FROM) break;
        if (i >= first) {
          await press('Back');
          await waitFor(() => expect(titles.indexOf(title()!)).toBeLessThan(i));
          // and on from there, by the button, to where we were
          for (let hops = 0; titles.indexOf(title()!) < i; hops++) {
            expect(hops, `stuck on "${title()}"`).toBeLessThan(titles.length);
            const at = titles.indexOf(title()!);
            await stepShown(titles[at]);
            expectSound(chapter.steps[at]);
            await press(/^(Next|Skip this step)$/);
            await waitFor(() => expect(title()).not.toBe(titles[at]));
          }
          await stepShown(step.title);
        }
        await forward(step, i < first ? 'skip' : 'do');
      }
      if (first + BACK_FROM >= titles.length) await ended(chapter);
      expect(requests).toEqual([]);
    });
  });
}
