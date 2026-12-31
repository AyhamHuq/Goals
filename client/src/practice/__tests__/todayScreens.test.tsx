import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, vi } from 'vitest';
import { act, cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { isMonthGoal } from '../../utils/goalPlan';
import { isPractice } from '../practiceMode';
import { button } from '../../components/tour/__tests__/setup';
import { bodyEnded, enterPractice, inside, it, NO_CHAPTER, renderSignedIn, serveRealAccount } from './app';
import { setToday, watchNetwork } from './helpers';

/* New month and Welcome back on their own pages: in practice on any day, and nowhere else. */

const { server, requests } = watchNetwork();
beforeAll(() => server.listen());
afterAll(() => server.close());
beforeEach(() => {
  window.history.replaceState(null, '', '/dashboard');
  window.scrollTo = vi.fn() as typeof window.scrollTo;
  serveRealAccount(server);
});
afterEach(async () => {
  if (isPractice()) await act(() => inside.practice.leave());
  cleanup();
  await bodyEnded();
  server.resetHandlers();
  localStorage.clear();
  vi.useRealTimers();
});

const NEW_MONTH = '/dashboard/new-month';
const WELCOME_BACK = '/dashboard/welcome-back';

/** The screen's own heading */
const heading = (text: string) => waitFor(() => expect(document.querySelector('h1')).toHaveTextContent(text));
const tap = async (name: string) => userEvent.click(await waitFor(() => button(name)));

async function open(day: string, path: string) {
  setToday(day);
  await renderSignedIn();
  requests.length = 0;
  await enterPractice(NO_CHAPTER);
  // A month nothing is set for, as the chapter has it
  const { store, family } = inside.practice;
  store!.deleteGoal(store!.meId, family!.goals.mindfulness);
  act(() => inside.go(path));
}

describe('outside practice', () => {
  it.each([NEW_MONTH, WELCOME_BACK])('%s is only Today', async (path) => {
    setToday('2026-12-15');
    window.history.replaceState(null, '', path);
    await renderSignedIn();
    await waitFor(() => expect(window.location.pathname).toBe('/dashboard'));
    expect(screen.queryByText(/New month|Welcome back/)).toBeNull();
    expect(await screen.findByText('No goals for December yet')).toBeInTheDocument();
  });
});

describe('in practice', () => {
  it.each([
    { day: '2026-12-01', shown: 'Tuesday, December 1' },
    { day: '2026-12-05', shown: 'Saturday, December 5' },
    { day: '2026-12-15', shown: 'Tuesday, December 1' },
    { day: '2026-12-31', shown: 'Tuesday, December 1' },
  ])('on $day New month is as it is in the first week', async ({ day, shown }) => {
    await open(day, NEW_MONTH);
    await heading("New month. Set December's goals.");
    expect(screen.getByText(shown)).toBeInTheDocument();
    expect(screen.getByText('Carry over from November')).toBeInTheDocument();
  });

  it('carries over in the practice family, then shows Today with the new goal', async () => {
    await open('2026-12-31', NEW_MONTH);
    await tap('Start December with 1 goal');
    // Today itself, not only its address: New month lists the same goal until it is gone
    await heading('December 31');
    await waitFor(() => expect(screen.getByText('Ten quiet minutes a day')).toBeInTheDocument());
    expect(window.location.pathname).toBe('/dashboard');
    expect(screen.getByText('December goals are set')).toBeInTheDocument();
    const { data, meId } = inside.practice.store!;
    const made = data.goals.filter((g) => g.user_id === meId && isMonthGoal(g) && g.start_date === '2026-12-01');
    expect(made.map((g) => g.title)).toEqual(['Ten quiet minutes a day']);
    expect(requests).toEqual([]);
  });

  it('Not now goes to Today', async () => {
    await open('2026-12-31', NEW_MONTH);
    await tap('Not now');
    await waitFor(() => expect(window.location.pathname).toBe('/dashboard'));
  });

  it('Welcome back plans the longer goals, and leads to Today', async () => {
    await open('2026-12-31', WELCOME_BACK);
    await heading('Welcome back, Test Person.');
    expect(screen.getByText('Read 420 pages together')).toBeInTheDocument();
    await tap('Keep my plan, go to Today');
    await waitFor(() => expect(window.location.pathname).toBe('/dashboard'));
    expect(requests).toEqual([]);
  });

  it('Welcome back leaves out a goal of one month: it can be a minute old', async () => {
    await open('2026-12-31', NEW_MONTH);
    await tap('Start December with 1 goal');
    await waitFor(() => expect(window.location.pathname).toBe('/dashboard'));
    act(() => inside.go(WELCOME_BACK));
    await heading('Welcome back, Test Person.');
    expect(screen.queryByText('Ten quiet minutes a day')).toBeNull();
  });
});
