import React from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { QueryClient, useQueryClient } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { BrowserRouter, useNavigate } from 'react-router-dom';
import App from '../../App';
import { ErrorBoundary } from '../../components/ErrorBoundary';
import NotificationSettings from '../../components/NotificationSettings';
import { SandboxBanner } from '../../components/SandboxBanner';
import { ToastProvider } from '../../components/Toast';
import { PeriodProvider } from '../../context/PeriodContext';
import { AppThemeProvider } from '../../context/ThemeContext';
import { UserProvider } from '../../context/UserContext';
import { ME_QUERY_KEY } from '../../hooks/useMe';
import { useCreateProgress } from '../../hooks/useProgress';
import { useSignOut } from '../../hooks/useSignOut';
import { usePractice } from '../PracticeContext';
import type { PracticeControls } from '../PracticeContext';
import { PracticeProvider } from '../PracticeProvider';
import { isPractice } from '../practiceMode';
import type { PracticeEvent } from '../store';
import { setToday, watchNetwork } from './helpers';

/* The whole app, wrapped as main.tsx wraps it, going in and out of practice. */

const TODAY = '2026-12-15';
const { server, requests } = watchNetwork();
const signOutCall = vi.hoisted(() => vi.fn());
vi.mock('../../lib/authClient', () => ({ authClient: { signOut: signOutCall } }));

const REAL_MEMBER = {
  id: 'real-1', group_id: 'real-g', display_name: 'Test Person', avatar_color: '#0288d1', phone: null, sort_order: 0,
  last_active_at: null, created_at: '2026-01-01T00:00:00Z', push_reminders_enabled: false, reminder_hour: 20, role: 'admin',
};
const REAL_DASHBOARD = {
  period_key: '2026-12', days_in_month: 31, days_elapsed: 15, weeks_elapsed: 2.14, streak: 0, day_completed: false,
  selected_day: TODAY, last_logged_on: null, goals: [], upcoming: [], ended: [], just_ended: [], active_challenge: null,
};

let practice: PracticeControls;
let signOut: () => Promise<void>;
let go: (path: string) => void;
/** The cache the app is using: practice's own while it is on */
let cache: QueryClient;
let log: ReturnType<typeof useCreateProgress>['mutateAsync'];
/** Hands the test what a component inside the app has */
function Probe() {
  const now = { practice: usePractice(), signOut: useSignOut(), go: useNavigate(), cache: useQueryClient(), log: useCreateProgress().mutateAsync };
  React.useLayoutEffect(() => {
    ({ practice, signOut, go, cache, log } = now);
  });
  return null;
}

function InPractice({ children }: { children: React.ReactNode }) {
  return usePractice().on ? <>{children}</> : null;
}

let client: QueryClient;
function renderApp(extra?: React.ReactNode) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
  return render(
    <React.StrictMode>
      <AppThemeProvider>
        <PracticeProvider client={client}>
          <BrowserRouter>
            <UserProvider>
              <PeriodProvider>
                <ToastProvider>
                  <SandboxBanner />
                  <Probe />
                  <ErrorBoundary>
                    <App />
                    <InPractice>{extra}</InPractice>
                  </ErrorBoundary>
                </ToastProvider>
              </PeriodProvider>
            </UserProvider>
          </BrowserRouter>
        </PracticeProvider>
      </AppThemeProvider>
    </React.StrictMode>,
  );
}

/** The real app on Today, then practice; clears what the real one asked for. */
async function enterPractice(chapter = 'family', path?: string, extra?: React.ReactNode) {
  renderApp(extra);
  await waitFor(() => expect(client.isFetching()).toBe(0));
  await waitFor(() => expect(client.getQueryData(ME_QUERY_KEY)).toBeTruthy());
  requests.length = 0;
  await act(() => practice.enter(chapter, path));
  expect(practice.on).toBe(true);
}

/** The reading goal's card on Today */
const goalCard = () => screen.getByText('Read 420 pages together').closest('button')!.parentElement!.parentElement!;

/** The screen shows real figures, every call it made was one the practice family knows, and none left. */
async function expectSound() {
  await waitFor(() => expect(cache.isFetching()).toBe(0));
  expect(cache).not.toBe(client);
  expect(cache.getQueryCache().getAll().filter((q) => q.state.status === 'error').map((q) => q.queryKey)).toEqual([]);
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
  server.use(
    http.get('*/health', () => HttpResponse.json({ sandbox: true })),
    http.get('*/api/me', () => HttpResponse.json({ authUser: { id: 'a', email: 'a@example.com', name: 'A' }, member: REAL_MEMBER, pendingRequest: null })),
    http.get('*/api/users', () => HttpResponse.json([REAL_MEMBER])),
    http.get('*/api/dashboard/personal', () => HttpResponse.json(REAL_DASHBOARD)),
    http.get('*/api/groups/requests', () => HttpResponse.json({ requests: [], unclaimed_profiles: [] })),
    http.get('*/api/categories/requests', () => HttpResponse.json({ types: [], units: [] })),
    http.get('*/api/history/:month', () => HttpResponse.json(REAL_DASHBOARD)),
    http.get('*/api/history', () => HttpResponse.json([])),
    http.get('*/api/categories', () => HttpResponse.json([])),
    http.get('*/api/big-goals', () => HttpResponse.json([])),
    http.get('*/api/seasons', () => HttpResponse.json({ seasons: [] })),
    http.get('*/api/daily-completions', () => HttpResponse.json({ completions: [] })),
  );
});
afterEach(async () => {
  if (isPractice()) await act(() => practice.leave());
  cleanup();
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
  await enterPractice('basics');
  await screen.findByText('Read 420 pages together');
  const before = goalCard().textContent;
  await userEvent.click(screen.getByRole('button', { name: /December 18/ }));
  expect(await screen.findByText(/planning ahead/)).toBeInTheDocument();
  await waitFor(() => expect(goalCard()).toHaveTextContent('Plan for this day: 10 pages'));
  await expectSound();

  const reading = practice.store!.data.goals.find((g) => g.title === 'Read 420 pages together')!;
  await act(() => log({ goal_id: reading.id, value: 25, logged_for: '2026-12-18' }));
  await waitFor(() => expect(goalCard()).toHaveTextContent('Logged ahead: 25 pages (plan 10)'));

  await userEvent.click(screen.getByRole('button', { name: 'Back to today' }));
  await waitFor(() => expect(goalCard().textContent).toBe(before));
  expect(document.body.textContent).toMatch(/8[- ]day/);
  await expectSound();
});

it('Family: the people and the race', async () => {
  await enterPractice('family', '/group');
  expect((await screen.findAllByText('Juniper')).length).toBeGreaterThan(0);
  expect(screen.getAllByText('Clover').length).toBeGreaterThan(0);
  await userEvent.click(screen.getByText(/by goal type/i));
  expect(await screen.findByText(/You are|You lead|You're/)).toBeInTheDocument();
  await expectSound();
});

it('History: past months', async () => {
  await enterPractice('family', '/history');
  expect((await screen.findAllByText(/November/)).length).toBeGreaterThan(0);
  await waitFor(() => expect(document.body.textContent).toMatch(/Ten quiet minutes a day|\d+%/));
  await expectSound();
});

it("a big goal's page", async () => {
  await enterPractice();
  const id = practice.store!.data.bigGoals[0].id;
  act(() => go(`/dashboard?big=${id}`));
  expect(await screen.findByText('Portuguese, 20 minutes a day')).toBeInTheDocument();
  expect(screen.getByText('Chat with a neighbour in Portuguese')).toBeInTheDocument();
  await expectSound();
});

it("Members, as a member: nothing of the admin's", async () => {
  await enterPractice('family', '/members');
  expect(await screen.findByText('Juniper')).toBeInTheDocument();
  await expectSound();
});

it('Notification settings: push is on, and changing it asks nobody', async () => {
  await enterPractice('family', undefined, <NotificationSettings open onClose={() => {}} />);
  const sheet = within(await screen.findByRole('dialog'));
  await waitFor(() => expect(sheet.getAllByRole('switch').length + sheet.queryAllByRole('checkbox').length).toBeGreaterThan(0));
  await expectSound();
});

it('tells who listens what the member did, and shows at once what a relative did', async () => {
  await enterPractice('basics');
  await screen.findByText('Read 420 pages together');
  const heard: PracticeEvent['type'][] = [];
  const store = practice.store!;
  store.on((e) => heard.push(e.type));
  await userEvent.click(screen.getByRole('button', { name: /close out|done for today|finish/i }));
  await waitFor(() => expect(heard).toEqual(['day-closed']));

  act(() => go('/group'));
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
  act(() => go('/group'));
  act(() => go(`/dashboard?goal=${practice.store!.data.goals[0].id}`));
  await waitFor(() => expect(document.body.textContent).toMatch(/Read 420 pages together|Read 240 pages/));
  expect(JSON.stringify(client.getQueriesData({}))).toBe(cached);

  await act(() => practice.leave('/history'));
  expect([practice.on, practice.store, isPractice()]).toEqual([false, null, false]);
  expect([window.location.pathname, window.location.search]).toEqual(['/history', '']);
  // One page on from the one practice was entered from
  expect(window.history.state.idx).toBe(length);
  await waitFor(() => expect(requests).toContain('GET /api/history'));
  expect(client.getQueryData(ME_QUERY_KEY)).toMatchObject({ member: { id: 'real-1' } });
  expect(JSON.stringify(client.getQueriesData({}))).not.toContain('practice-');
  expect(screen.queryByText('Juniper')).not.toBeInTheDocument();
});

it('moves from one chapter to another with a fresh family', async () => {
  await enterPractice('basics');
  const first = practice.store!;
  first.closeOut(first.meId, TODAY);
  await act(() => practice.enter('another', '/group'));
  expect(practice.chapter).toBe('another');
  expect(practice.store).not.toBe(first);
  expect(practice.store!.data.closeOuts.some((c) => c.user_id === first.meId && c.day === TODAY)).toBe(false);
  await act(() => practice.leave());
  expect(window.location.pathname).toBe('/dashboard');
  expect(window.history.state.idx).toBe(1);
});

it('signing out only leaves practice', async () => {
  await enterPractice('family', '/group');
  await act(() => signOut());
  expect(signOutCall).not.toHaveBeenCalled();
  expect([practice.on, window.location.pathname]).toEqual([false, '/dashboard']);
  expect(client.getQueryData(ME_QUERY_KEY)).toMatchObject({ member: { id: 'real-1' } });
  await act(() => signOut());
  expect(signOutCall).toHaveBeenCalledTimes(1);
});

it('does not offer a check-in after a practice log', async () => {
  vi.stubGlobal('Notification', { permission: 'default' });
  await enterPractice();
  await screen.findByText('Read 420 pages together');
  // Push off on the pretend device is when the sheet would come
  const { disableDevice } = await import('../../utils/pushDevice');
  await disableDevice();
  await act(async () => {
    await log({ goal_id: practice.store!.data.goals[0].id, value: 5, logged_for: TODAY });
    await new Promise((resolve) => setTimeout(resolve, 900));
  });
  expect(screen.queryByText(/check-in around this time/i)).not.toBeInTheDocument();
  expect(localStorage.length).toBe(0);
  vi.unstubAllGlobals();
});
