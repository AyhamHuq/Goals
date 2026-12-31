import { afterAll, afterEach, beforeAll, beforeEach, expect, vi } from 'vitest';
import { act, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { inside, it, TODAY } from '../../../practice/__tests__/app';
import { watchNetwork } from '../../../practice/__tests__/helpers';
import basics from '../chapters/basics';
import bigGoals from '../chapters/big-goals';
import newGoal from '../chapters/new-goal';
import schedules from '../chapters/schedules';
import type { Chapter } from '../types';
import { button, endTest, press, startChapter, startTest, stepShown, title } from './setup';

/* Steps that end when a control has been used, by hand as people do it: play.tsx only sets values. */

const { server } = watchNetwork();
beforeAll(() => server.listen());
afterAll(() => server.close());
beforeEach(() => startTest(server));
afterEach(() => endTest(server));

const on = (name: string) => document.querySelector<HTMLElement>(`[data-tour="${name}"]`)!;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function startAt(chapter: Chapter, step: string) {
  await startChapter(chapter);
  while (title() !== step) {
    const from = title();
    await press(/^(Next|Skip this step)$/);
    await waitFor(() => expect(title()).not.toBe(from));
    await stepShown(title()!);
  }
}

it('a slider step ends when the slider is let go, wherever that is', async () => {
  await startAt(schedules, 'Steady or aggressive?');
  const slider = on('schedule-slider').querySelector<HTMLElement>('.MuiSlider-root')!;
  slider.getBoundingClientRect = vi.fn(() => new DOMRect(0, 0, 100, 40));
  const at = { button: 0, buttons: 1, clientX: 60, clientY: 20 };
  fireEvent.pointerDown(slider, at);
  fireEvent.mouseDown(slider, at);
  // The curve has changed already; the member may still be looking for the right place
  expect(slider.querySelector('input')).toHaveValue('0.6');
  await wait(1000);
  expect(title()).toBe('Steady or aggressive?');
  // Moving it makes the curve taller, which pushes the slider down: the click lands beside it
  fireEvent.pointerUp(document.body);
  fireEvent.mouseUp(document.body);
  fireEvent.click(document.body);
  await stepShown('Add a rest day');
});

it('a touch that turned into scrolling is not a use', async () => {
  await startAt(schedules, 'Steady or aggressive?');
  fireEvent.pointerDown(on('schedule-slider'));
  fireEvent.pointerCancel(on('schedule-slider'));
  fireEvent.pointerUp(document.body);
  await wait(1000);
  expect(title()).toBe('Steady or aggressive?');
});

it('a field is used by typing in it, not by tapping it', async () => {
  await startAt(newGoal, 'How much?');
  const field = on('goal-target');
  await userEvent.click(field);
  await wait(1000);
  expect(title()).toBe('How much?');
  await userEvent.type(field, '600');
  await stepShown('Is it realistic?');
  expect(field).toHaveValue('600');
});

/** The outer edge of the light: the first thing painted under the card. */
const litBox = () => {
  const { left, top, width, height } = document.querySelector<HTMLElement>('#practice-host > [aria-hidden="true"]')!.style;
  return { left, top, width, height };
};
const boxed = (el: Element, left: number, top: number, width: number, height: number) => {
  el.getBoundingClientRect = () => new DOMRect(left, top, width, height);
};

it('the light stops where the form stops scrolling, short of its buttons', async () => {
  await startAt(newGoal, 'How much?');
  boxed(on('goal-form'), 0, 0, 360, 760);
  boxed(on('goal-amount'), 0, 100, 360, 440);
  boxed(on('goal-how-much'), 20, 300, 320, 400);
  // To 540, where the button's place begins, and a pixel of air
  await waitFor(() => expect(litBox()).toEqual({ left: '19px', top: '299px', width: '322px', height: '242px' }));
});

it('what the step points at next is brought into view, once', async () => {
  await startAt(schedules, 'Add a rest day');
  const scrolled: string[] = [];
  HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
    scrolled.push(this.dataset.tour!);
  };
  await userEvent.click(on('schedule-advanced-open'));
  await waitFor(() => expect(scrolled).toEqual(['weekdays']));
  await wait(200);
  expect(scrolled).toEqual(['weekdays']);
  Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
});

it('a slow phone gets longer to close a form by itself', async () => {
  await startAt(basics, 'Pick an amount, or type your own');
  let frames = 0;
  let framesAtEscape: number | null = null;
  const onEscape = () => {
    framesAtEscape ??= frames;
  };
  document.addEventListener('keydown', onEscape, true);
  // Every frame takes half a second
  vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) =>
    window.setTimeout(() => {
      const from = performance.now();
      while (performance.now() - from < 500);
      if (title() === 'Close out your day') frames += 1;
      frame(performance.now());
    }));
  // Saved, and the sheet is still there
  const { store } = inside.practice;
  await act(() => inside.log({ goal_id: store!.data.goals[0].id, value: 12, logged_for: TODAY }));
  // Not for ever, but for more than the one frame that its time in ms would be here
  await waitFor(() => expect(framesAtEscape).not.toBeNull());
  expect(framesAtEscape).toBeGreaterThan(5);
  document.removeEventListener('keydown', onEscape, true);
});

it('a skipped form is gone before the next step counts as there', async () => {
  await startAt(schedules, 'Check your plan');
  await press('Skip this step');
  // It goes back through its own pages first, one at a time
  await stepShown('Coming up and Ended');
  expect(document.querySelector('[data-tour="goal-form"]')?.closest('.MuiModal-root:not([aria-hidden="true"])') ?? null).toBeNull();
});

const room = () => document.documentElement.style.getPropertyValue('--tour-form-top');

it('a form that fills the phone starts under the card while all of it is lit', async () => {
  await startAt(schedules, 'Make it longer');
  // Only a part of it: the card finds a place around that
  expect(room()).toBe('');
  await press('Skip this step');
  await stepShown('Seasons');
  await press('Next');
  await stepShown('How much in all?');
  // jsdom has no sizes, so this is a card of nothing with its margins
  await waitFor(() => expect(room()).toBe('24px'));
  await userEvent.click(button('Leave'));
  await waitFor(() => expect(room()).toBe(''));
});

it('what to use is brought into view again once the form has made that room', async () => {
  const scrolled: string[] = [];
  HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
    scrolled.push(`${this.dataset.tour} with ${room() || 'no room yet'}`);
  };
  await startAt(bigGoals, 'Name it');
  await waitFor(() => expect(scrolled).toContain('big-goal-name with 24px'));
  Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
});
