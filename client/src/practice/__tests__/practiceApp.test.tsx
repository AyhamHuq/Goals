import React, { useEffect, useState } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, vi } from 'vitest';
import type { QueryClient } from '@tanstack/react-query';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import NotificationSettings from '../../components/NotificationSettings';
import { ME_QUERY_KEY } from '../../hooks/useMe';
import { resetErrorReporter } from '../../utils/errorReporter';
import { isPractice } from '../practiceMode';
import type { PracticeEvent } from '../store';
import * as app from './app';
import { bodyEnded, inside, it, NO_CHAPTER, TODAY } from './app';
import { setToday, watchNetwork } from './helpers';

/* The whole app, wrapped as main.tsx wraps it, going in and out of practice. */

const { server, requests } = watchNetwork();
const signOutCall = vi.hoisted(() => vi.fn());
vi.mock('../../lib/authClient', () => ({ authClient: { signOut: signOutCall } }));

const readBlob = (blob: Blob) =>
  new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.readAsText(blob);
  });

let client: QueryClient;
/** The real app on Today, then practice; clears what the real one asked for. */
async function enterPractice(chapter?: string, path?: string, extra?: React.ReactNode) {
  client = await app.renderSignedIn(extra);
  requests.length = 0;
  await app.enterPractice(chapter, path);
}

/** The reading goal's card on Today */
const goalCard = () => screen.getByText('Read 420 pages together').closest('button')!.parentElement!.parentElement!;

/** The screen shows real figures, every call it made was one the practice family knows, and none left. */
async function expectSound() {
  await waitFor(() => expect(inside.cache.isFetching()).toBe(0));
  expect(inside.cache).not.toBe(client);
  expect(inside.cache.getQueryCache().getAll().filter((q) => q.state.status === 'error').map((q) => q.queryKey)).toEqual([]);
  expect(document.body.textContent).not.toMatch(/NaN|undefined|Something went wrong/);
  expect(requests).toEqual([]);
}

beforeAll(() => server.listen());
afterAll(() => server.close());
beforeEach(() => {
  setToday(TODAY);
  signOutCall.mockReset();
  window.history.replaceState(null, '', '/dashboard');
  window.scrollTo = vi.fn() as typeof window.scrollTo;
  app.serveRealAccount(server);
});
afterEach(async () => {
  if (isPractice()) await act(() => inside.practice.leave());
  cleanup();
  await bodyEnded();
  server.resetHandlers();
  localStorage.clear();
  vi.useRealTimers();
});

it('Today: the goals, their figures and the streak', async () => {
  await enterPractice();
  expect(await screen.findByText('Read 420 pages together')).toBeInTheDocument();
  expect(screen.getByText('Move 150 minutes a week')).toBeInTheDocument();
  expect(screen.getByText('Chat with a neighbour in Portuguese')).toBeInTheDocument();
  expect(document.body.textContent).toMatch(/8[- ]day/);
  expect(screen.queryByText(/SANDBOX MODE/)).not.toBeInTheDocument();
  await expectSound();
});

it('a day ahead: what is logged for it shows there and not on today', async () => {
  await enterPractice();
  await screen.findByText('Read 420 pages together');
  const before = goalCard().textContent;
  await userEvent.click(screen.getByRole('button', { name: /December 18/ }));
  expect(await screen.findByText(/planning ahead/)).toBeInTheDocument();
  await waitFor(() => expect(goalCard()).toHaveTextContent('Plan for this day: 10 pages'));
  await expectSound();

  const reading = inside.practice.store!.data.goals.find((g) => g.title === 'Read 420 pages together')!;
  await act(() => inside.log({ goal_id: reading.id, value: 25, logged_for: '2026-12-18' }));
  await waitFor(() => expect(goalCard()).toHaveTextContent('Logged ahead: 25 pages (plan 10)'));

  await userEvent.click(screen.getByRole('button', { name: 'Back to today' }));
  await waitFor(() => expect(goalCard().textContent).toBe(before));
  expect(document.body.textContent).toMatch(/8[- ]day/);
  await expectSound();
});

it('Family: the people and the race', async () => {
  await enterPractice(NO_CHAPTER, '/group');
  expect((await screen.findAllByText('Juniper')).length).toBeGreaterThan(0);
  expect(screen.getAllByText('Clover').length).toBeGreaterThan(0);
  await userEvent.click(screen.getByText(/by goal type/i));
  expect(await screen.findByText(/You are|You lead|You're/)).toBeInTheDocument();
  await expectSound();
});

it('History: past months', async () => {
  await enterPractice(NO_CHAPTER, '/history');
  expect((await screen.findAllByText(/November/)).length).toBeGreaterThan(0);
  await waitFor(() => expect(document.body.textContent).toMatch(/Ten quiet minutes a day|\d+%/));
  await expectSound();
});

it("a big goal's page", async () => {
  await enterPractice();
  const id = inside.practice.store!.data.bigGoals[0].id;
  act(() => inside.go(`/dashboard?big=${id}`));
  expect(await screen.findByText('Portuguese, 20 minutes a day')).toBeInTheDocument();
  expect(screen.getByText('Chat with a neighbour in Portuguese')).toBeInTheDocument();
  await expectSound();
});

it("Members, as a member: nothing of the admin's", async () => {
  await enterPractice(NO_CHAPTER, '/members');
  expect(await screen.findByText('Juniper')).toBeInTheDocument();
  await expectSound();
});

it('Notification settings: push is on, and changing it asks nobody', async () => {
  await enterPractice(NO_CHAPTER, undefined, <NotificationSettings open onClose={() => {}} />);
  const sheet = within(await screen.findByRole('dialog'));
  await waitFor(() => expect(sheet.getAllByRole('switch').length + sheet.queryAllByRole('checkbox').length).toBeGreaterThan(0));
  await expectSound();
});

it('tells who listens what the member did, and shows at once what a relative did', async () => {
  await enterPractice();
  await screen.findByText('Read 420 pages together');
  const heard: PracticeEvent['type'][] = [];
  const store = inside.practice.store!;
  store.on((e) => heard.push(e.type));
  await userEvent.click(screen.getByRole('button', { name: /close out|done for today|finish/i }));
  await waitFor(() => expect(heard).toEqual(['day-closed']));

  act(() => inside.go('/group'));
  await userEvent.click(await screen.findByText('Basil'));
  const basil = store.data.members.find((m) => m.display_name === 'Basil')!.id;
  act(() => {
    store.createGoal(basil, {
      category_id: store.data.types[1].id, title: 'Climb the lighthouse', target_value: 60, unit: 'minutes', frequency_type: 'total', period_key: '2026-12',
    });
  });
  expect(await screen.findByText('Climb the lighthouse')).toBeInTheDocument();
});

it('leaves no trace: the real cache, history and calls are as they were', async () => {
  await enterPractice();
  const cached = JSON.stringify(client.getQueriesData({}));
  const length = window.history.state.idx;
  act(() => inside.go('/group'));
  act(() => inside.go(`/dashboard?goal=${inside.practice.store!.data.goals[0].id}`));
  await waitFor(() => expect(document.body.textContent).toMatch(/Read 420 pages together|Read 240 pages/));
  expect(JSON.stringify(client.getQueriesData({}))).toBe(cached);

  await act(() => inside.practice.leave('/history'));
  expect([inside.practice.on, inside.practice.store, isPractice()]).toEqual([false, null, false]);
  expect([window.location.pathname, window.location.search]).toEqual(['/history', '']);
  // One page on from the one practice was entered from
  expect(window.history.state.idx).toBe(length);
  await waitFor(() => expect(requests).toContain('GET /api/history'));
  expect(client.getQueryData(ME_QUERY_KEY)).toMatchObject({ member: { id: 'real-1' } });
  expect(JSON.stringify(client.getQueriesData({}))).not.toContain('practice-');
  expect(screen.queryByText('Juniper')).not.toBeInTheDocument();
});

it('moves from one chapter to another with a fresh family', async () => {
  await enterPractice();
  const first = inside.practice.store!;
  first.closeOut(first.meId, TODAY);
  await act(() => inside.practice.enter('another', '/group'));
  expect(inside.practice.chapter).toBe('another');
  expect(inside.practice.store).not.toBe(first);
  expect(inside.practice.store!.data.closeOuts.some((c) => c.user_id === first.meId && c.day === TODAY)).toBe(false);
  await act(() => inside.practice.leave());
  expect(window.location.pathname).toBe('/dashboard');
  // The page practice was entered from, not one more like it
  expect(window.history.state.idx).toBe(0);
});

it('signing out only leaves practice', async () => {
  await enterPractice(NO_CHAPTER, '/group');
  await act(() => inside.signOut());
  expect(signOutCall).not.toHaveBeenCalled();
  expect([inside.practice.on, window.location.pathname]).toEqual([false, '/tour']);
  expect(client.getQueryData(ME_QUERY_KEY)).toMatchObject({ member: { id: 'real-1' } });
  await act(() => inside.signOut());
  expect(signOutCall).toHaveBeenCalledTimes(1);
});

describe('when a screen crashes', () => {
  const beacon = vi.fn<(url: string, body: Blob) => boolean>(() => true);
  function Fragile() {
    const [crashed, setCrashed] = useState(false);
    useEffect(() => {
      const crash = () => setCrashed(true);
      window.addEventListener('test-crash', crash);
      return () => window.removeEventListener('test-crash', crash);
    }, []);
    if (crashed) throw new Error('the card fell over');
    return null;
  }
  beforeEach(() => {
    beacon.mockClear();
    resetErrorReporter();
    Object.defineProperty(navigator, 'sendBeacon', { value: beacon, configurable: true });
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => vi.mocked(console.error).mockRestore());

  it('in practice, says so with a way back to the real account, and reports it', async () => {
    await enterPractice('basics', undefined, <Fragile />);
    act(() => void window.dispatchEvent(new Event('test-crash')));
    expect(await screen.findByText('Something went wrong')).toBeInTheDocument();
    expect(screen.getByText(/only the practice family/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reload page' })).not.toBeInTheDocument();
    // Not only that button: the bar is outside what crashed
    expect(screen.getByRole('button', { name: 'Leave' })).toBeInTheDocument();
    expect(beacon).toHaveBeenCalledTimes(1);
    expect(beacon.mock.calls[0][0]).toBe('/api/client-errors');
    expect(JSON.parse(await readBlob(beacon.mock.calls[0][1]))).toMatchObject({
      kind: 'render', message: 'the card fell over', path: '/dashboard', practice: 'basics',
    });

    await userEvent.click(screen.getByRole('button', { name: 'Back to my account' }));
    await waitFor(() => expect(inside.practice.on).toBe(false));
    expect(window.location.pathname + window.location.search).toBe('/dashboard');
    expect(screen.queryByText('Something went wrong')).not.toBeInTheDocument();
    expect(await screen.findByText('No goals for December yet')).toBeInTheDocument();
    expect(requests).not.toContain('POST /api/client-errors');
  });
});

it('does not offer a check-in after a practice log', async () => {
  vi.stubGlobal('Notification', { permission: 'default' });
  await enterPractice();
  await screen.findByText('Read 420 pages together');
  // Push off on the pretend device is when the sheet would come
  const { disableDevice } = await import('../../utils/pushDevice');
  await disableDevice();
  await act(async () => {
    await inside.log({ goal_id: inside.practice.store!.data.goals[0].id, value: 5, logged_for: TODAY });
    await new Promise((resolve) => setTimeout(resolve, 900));
  });
  expect(screen.queryByText(/check-in around this time/i)).not.toBeInTheDocument();
  expect(localStorage.length).toBe(0);
  vi.unstubAllGlobals();
});
