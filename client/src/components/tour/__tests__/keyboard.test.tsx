import { afterAll, afterEach, beforeAll, beforeEach, expect, vi } from 'vitest';
import { act, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { inside, it } from '../../../practice/__tests__/app';
import { watchNetwork } from '../../../practice/__tests__/helpers';
import basics from '../chapters/basics';
import newGoal from '../chapters/new-goal';
import type { Chapter } from '../types';
import { button, card, endTest, press, startChapter, startTest, stepShown, title } from './setup';

/*
 * Typing on a phone. Its keyboard covers half of the screen and slides the page under what is pinned
 * to it, so the tour gets out of the way until the keyboard is gone.
 */

const { server } = watchNetwork();
beforeAll(() => server.listen());
afterAll(() => server.close());
let touch: boolean;
beforeEach(() => {
  startTest(server);
  touch = true;
  const asked = window.matchMedia;
  vi.stubGlobal('matchMedia', (query: string) => ({ ...asked(query), ...(query === '(pointer: coarse)' && { matches: touch }) }));
});
afterEach(() => endTest(server));

const on = (name: string) => document.querySelector<HTMLInputElement>(`[data-tour="${name}"]`)!;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** iOS slides the page up as far as it goes, so that the visible part ends where the page does. */
function keyboard(up: boolean) {
  const taken = up ? 300 : 0;
  vi.stubGlobal('visualViewport', { scale: 1, height: window.innerHeight - taken, offsetTop: taken });
}

const aside = () => card().style.visibility === 'hidden' && !document.querySelector('#practice-host > [aria-hidden="true"]');

async function startAt(chapter: Chapter, step: string) {
  await startChapter(chapter);
  while (title() !== step) {
    const from = title();
    await press(/^(Next|Skip this step)$/);
    await waitFor(() => expect(title()).not.toBe(from));
    await stepShown(title()!);
  }
  expect(aside()).toBe(false);
}

it('steps aside from the tap on a field until the keyboard is gone', async () => {
  await startAt(basics, 'Pick an amount, or type your own');
  const amount = on('log-amount').matches('input') ? on('log-amount') : on('log-amount').querySelector('input')!;
  await userEvent.click(amount);
  // Before the keyboard is there: it takes a moment to come up
  await waitFor(() => expect(aside()).toBe(true));
  keyboard(true);
  await wait(1300);
  expect(aside()).toBe(true);
  // iOS takes the focus away first, and slides the page back after that
  act(() => amount.blur());
  await wait(300);
  expect(aside()).toBe(true);
  keyboard(false);
  await waitFor(() => expect(aside()).toBe(false));
  expect(title()).toBe('Pick an amount, or type your own');
});

it('does not go on to the next step while the member is typing', async () => {
  await startAt(newGoal, 'How much?');
  await userEvent.click(on('goal-target'));
  keyboard(true);
  await userEvent.type(on('goal-target'), '6');
  await wait(1300);
  expect(title()).toBe('How much?');
  await userEvent.type(on('goal-target'), '00');
  expect(on('goal-target')).toHaveValue('600');
  act(() => on('goal-target').blur());
  keyboard(false);
  await stepShown('Is it realistic?');
  expect(aside()).toBe(false);
});

it('a tap on what is not part of the step closes the keyboard, and does nothing else', async () => {
  await startAt(newGoal, 'How much?');
  const goals = inside.practice.store!.data.goals.length;
  await userEvent.click(on('goal-target'));
  keyboard(true);
  await userEvent.type(on('goal-target'), '600');
  await waitFor(() => expect(aside()).toBe(true));
  await userEvent.click(on('goal-next'));
  expect(document.activeElement).not.toBe(on('goal-target'));
  keyboard(false);
  await stepShown('Is it realistic?');
  expect(inside.practice.store!.data.goals).toHaveLength(goals);
});

it("comes back when the keyboard is put away with the phone's own button, which leaves the field focused", async () => {
  await startAt(newGoal, 'How much?');
  await userEvent.click(on('goal-target'));
  keyboard(true);
  await waitFor(() => expect(aside()).toBe(true));
  await wait(1100);
  keyboard(false);
  await waitFor(() => expect(aside()).toBe(false));
  expect(document.activeElement).toBe(on('goal-target'));
});

it('comes back also when the phone goes on saying that the keyboard is there', async () => {
  await startAt(newGoal, 'How much?');
  await userEvent.click(on('goal-target'));
  keyboard(true);
  await waitFor(() => expect(aside()).toBe(true));
  act(() => on('goal-target').blur());
  await wait(300);
  expect(aside()).toBe(true);
  await waitFor(() => expect(aside()).toBe(false), { timeout: 3000 });
});

it('zoomed in is not a keyboard', async () => {
  await startAt(basics, 'Pick an amount, or type your own');
  vi.stubGlobal('visualViewport', { scale: 2, height: window.innerHeight / 2, offsetTop: 100 });
  await wait(200);
  expect(aside()).toBe(false);
});

it('stays where it is on a computer, where nothing covers it', async () => {
  await startAt(newGoal, 'How much?');
  touch = false;
  await userEvent.click(on('goal-target'));
  await wait(200);
  expect(aside()).toBe(false);
  expect(button('Skip this step', card())).toBeInTheDocument();
});
