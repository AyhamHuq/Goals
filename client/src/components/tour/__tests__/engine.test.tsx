import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { inside } from '../../../practice/__tests__/app';
import { watchNetwork } from '../../../practice/__tests__/helpers';
import type { Chapter } from '../types';
import { endTest, light, press, startChapter, startTest, stepShown, title } from './setup';

/* The kinds of step chapter 1 has no use for, on a chapter made for this. */

const { made } = vi.hoisted(() => ({ made: {} as Chapter }));
vi.mock('../registry', () => ({ chapters: [made, { ...made, order: 100, id: 'after', name: 'After', steps: [{ title: 'After', text: 'x' }] }] }));
Object.assign(made, {
  order: 99,
  id: 'made',
  name: 'Made',
  line: 'Made for a test',
  ending: { title: 'The end', text: 'Bye.' },
  steps: [
    { title: 'Open', text: 'x', target: { name: 'log-button', of: (f) => f.goals.reading }, do: { shows: 'log-sheet' } },
    {
      title: 'Type',
      text: 'x',
      needs: 'log-sheet',
      target: ['not-there', 'log-sheet'],
      do: { event: 'logged', if: (e) => 'entry' in e && Number(e.entry.value) === 33 },
      how: [{ fill: 'log-sheet', with: '33' }, { click: 'log-save' }],
      skipDoesIt: true,
    },
    { title: 'Open again', text: 'x', target: { name: 'log-button', of: (f) => f.goals.reading }, do: { shows: 'log-sheet' } },
    { title: 'Use it', text: 'x', needs: 'log-sheet', target: 'log-sheet', do: { used: 'log-sheet' } },
    { title: 'Still open', text: 'x', needs: 'log-sheet', target: 'log-sheet' },
    { title: 'Open the goal', text: 'x', target: { name: 'goal-card', of: (f) => f.goals.reading }, do: { hides: 'goal-list' } },
    { title: 'Go to Family', text: 'x', target: 'nav-family', do: { at: '/group' }, skipDoesIt: true },
    { title: 'Family', text: 'x', path: '/group' },
    { title: 'Still Family', text: 'x' },
    { title: 'Today again', text: 'x', path: '/dashboard', target: 'goal-list' },
  ],
} satisfies Chapter);

const { server } = watchNetwork();
beforeAll(() => server.listen());
afterAll(() => server.close());
beforeEach(() => startTest(server));
afterEach(() => endTest(server));

const values = () => inside.practice.store!.data.entries.map((e) => Number(e.value));
const sheet = () => screen.queryByRole('dialog');

it('by hand', async () => {
  await startChapter(made);
  await userEvent.click(screen.getByRole('button', { name: /^Log progress for Read 420/ }));
  await stepShown('Type');
  // The second name of the target, as the first is not on the screen
  expect(light()).toBe('lit');
  const amount = () => within(sheet()!).getByRole('spinbutton');
  await userEvent.clear(amount());
  await userEvent.type(amount(), '12');
  await userEvent.click(within(sheet()!).getByRole('button', { name: 'Log 12 pages' }));
  // Logged, but not what the step asks for: back to where that can be done
  await stepShown('Open');
  expect(values()).toContain(12);
  await press('Next'); // done before, so not "Skip"; it opens the sheet all the same
  await stepShown('Type');
  await userEvent.clear(amount());
  await userEvent.type(amount(), '33');
  await userEvent.click(within(sheet()!).getByRole('button', { name: 'Log 33 pages' }));
  await stepShown('Open again');
  await userEvent.click(screen.getByRole('button', { name: /^Log progress for Read 420/ }));
  await stepShown('Use it');
  await userEvent.click(within(sheet()!).getByRole('button', { name: '20 pages' }));
  await stepShown('Still open');
  expect(sheet()).toBeInTheDocument();
  await press('Next');
  await stepShown('Open the goal');
  expect(sheet()).not.toBeInTheDocument();
  await userEvent.click(document.querySelector('[data-tour="goal-card"]')!);
  await stepShown('Go to Family');
  await userEvent.click(screen.getByRole('link', { name: 'Family' }));
  await stepShown('Family');
  expect(window.location.pathname).toBe('/group');
  await press('Next');
  await stepShown('Still Family');
  expect(window.location.pathname).toBe('/group');
  await press('Back');
  await stepShown('Family');
  await press('Back');
  await stepShown('Go to Family');
  await press('Back');
  await stepShown('Open the goal');
  expect(window.location.pathname + window.location.search).toBe('/dashboard');
}, 30_000);

it('skipped: done for the member when a later step needs it', async () => {
  await startChapter(made);
  for (const step of made.steps) {
    await stepShown(step.title);
    await press(/^(Next|Skip this step)$/);
    await waitFor(() => expect(title()).not.toBe(step.title), { timeout: 5000 });
  }
  await stepShown('The end');
  expect(values()).toContain(33);
}, 30_000);

it('the next chapter starts from the ending, with a family of its own', async () => {
  await startChapter(made);
  const first = inside.practice.store;
  while (title() !== 'The end') {
    const from = title();
    await press(/^(Next|Skip this step)$/);
    await waitFor(() => expect(title()).not.toBe(from), { timeout: 5000 });
    await stepShown(title()!);
  }
  await press('Next chapter: After');
  await stepShown('After');
  expect(inside.practice.store).not.toBe(first);
  await press('Next');
  await stepShown('The end');
  expect(screen.queryByRole('button', { name: /^Next chapter/ })).not.toBeInTheDocument();
  expect(JSON.parse(localStorage.getItem('goals.tour.finished.real-1')!)).toEqual(['made', 'after']);
}, 30_000);
