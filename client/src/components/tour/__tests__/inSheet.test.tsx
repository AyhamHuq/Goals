import { afterAll, afterEach, beforeAll, beforeEach, expect, vi } from 'vitest';
import { waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { inside, it, setDesktop } from '../../../practice/__tests__/app';
import { watchNetwork } from '../../../practice/__tests__/helpers';
import family from '../chapters/family';
import { GAP } from '../place';
import { findTarget } from '../targets';
import { card, endTest, press, startChapter, startTest, stepShown } from './setup';

/* A step about one part of a sheet, which can be further down it than there is room for. */

const { server } = watchNetwork();
beforeAll(() => server.listen());
afterAll(() => server.close());
beforeEach(() => startTest(server));
afterEach(async () => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
  await endTest(server);
});

const SHEET_TOP = 220;
const cheer = family.steps.find((s) => s.title === 'Cheer an entry')!;

/** jsdom lays nothing out: a sheet from SHEET_TOP down, and in it the entry and its heart. */
function layOut(entryTop = window.innerHeight - 80) {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const box = (top: number, bottom: number) => new DOMRect(0, top, 360, bottom - top);
    if (this.matches('.MuiPaper-root')) return box(SHEET_TOP, window.innerHeight);
    if (this.matches('[data-tour="entry"], [data-tour="cheer"]')) return box(entryTop, window.innerHeight - 10);
    return box(0, 0);
  });
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(150);
}

async function openGoal() {
  await startChapter(family);
  for (const step of family.steps.slice(0, family.steps.indexOf(cheer))) {
    await stepShown(step.title);
    await press(/^(Next|Skip this step)$/);
  }
  await stepShown(cheer.title);
}

it('on a phone the card is over the sheet, not over what is above the lit part', async () => {
  layOut();
  await openGoal();
  await waitFor(() => expect(parseFloat(card().style.top)).toBe(SHEET_TOP - GAP - 150));
});

it('lights nothing that is scrolled out of the sheet', async () => {
  layOut(SHEET_TOP - 100);
  await openGoal();
  const lit = document.querySelector<HTMLElement>('#practice-host > [aria-hidden="true"]')!;
  // The light goes a pixel round what it is on
  await waitFor(() => expect(parseFloat(lit.style.top)).toBe(SHEET_TOP - 1));
});

it('on a computer the card is beside what is lit, as on a page', async () => {
  setDesktop(true);
  layOut();
  await openGoal();
  await waitFor(() => expect(parseFloat(card().style.top)).toBe(window.innerHeight - 80 - GAP - 150));
});

it('keeps the lit part in view while the sheet makes room for the card, and leaves scrolling alone after that', async () => {
  let height = 600;
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(() => height);
  const scrolled: Element[] = [];
  HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
    scrolled.push(this);
  };
  const frames = () => new Promise((resolve) => setTimeout(resolve, 100));
  await openGoal();
  await frames();
  scrolled.length = 0;
  await frames();
  expect(scrolled).toEqual([]);
  height = 450;
  const heart = findTarget('cheer', inside.practice.family!)!;
  await waitFor(() => expect(scrolled).toEqual([findTarget('entry', inside.practice.family!), heart]));
  await userEvent.click(heart);
  await stepShown('Race by goal type');
  await waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
});
