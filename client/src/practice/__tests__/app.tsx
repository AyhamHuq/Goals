/* eslint-disable react-refresh/only-export-components -- a test helper, never hot-reloaded */
import React from 'react';
import { expect, it as vitestIt, vi } from 'vitest';
import { QueryClient, useQueryClient } from '@tanstack/react-query';
import { act, configure, render, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import type { SetupServer } from 'msw/node';
import { BrowserRouter, useNavigate } from 'react-router-dom';
import App from '../../App';
import { ErrorBoundary } from '../../components/ErrorBoundary';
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

/* The whole app for tests, wrapped as main.tsx wraps it, on the made-up account of an admin. */

// Limits for a test that hangs, not for one that is slow: a busy machine can take many times as long.
// One wait gives up well before its test does, so the failure names what was waited for.
const WAIT = 15_000;
const TEST = 90_000;
configure({ asyncUtilTimeout: WAIT });
vi.setConfig({ testTimeout: TEST, hookTimeout: TEST });

/** The body of the running test, and whether vitest is done with it */
let body: Promise<unknown> = Promise.resolve();
let over = false;
type Body<A extends unknown[]> = (...args: A) => void | Promise<void>;
const kept = <A extends unknown[]>(fn: Body<A>): Body<A> => async (...args) => {
  over = false;
  const run = (async () => fn(...args))();
  body = run.catch(() => {});
  return run;
};

/**
 * vitest's `it` for tests that drive the app. A test that times out is not stopped: its body goes on
 * clicking in the page, which by then is the next test's. This keeps hold of it for `bodyEnded`.
 */
export const it = Object.assign(
  (name: string, fn: Body<[]>, limit?: number) => vitestIt(name, kept(fn), limit),
  { each: <T,>(cases: readonly T[]) => (name: string, fn: Body<[T]>, limit?: number) => vitestIt.each(cases as T[])(name, (one) => kept(fn)(one as T), limit) },
);

/** For afterEach, once the app is off the page: waits for a timed-out body, which cannot get far without it. */
export async function bodyEnded() {
  over = true;
  await body;
}

export const TODAY = '2026-12-15';
/** Practice with nothing laid over it: no chapter has this id, so there is no card and all can be tapped */
export const NO_CHAPTER = 'no-chapter';

export const REAL_MEMBER = {
  id: 'real-1', group_id: 'real-g', display_name: 'Test Person', avatar_color: '#0288d1', phone: null, sort_order: 0,
  last_active_at: null, created_at: '2026-01-01T00:00:00Z', push_reminders_enabled: false, reminder_hour: 20, role: 'admin',
};
export const REAL_DASHBOARD = {
  period_key: '2026-12', days_in_month: 31, days_elapsed: 15, weeks_elapsed: 2.14, streak: 0, day_completed: false,
  selected_day: TODAY, last_logged_on: null as string | null, goals: [] as unknown[], upcoming: [], ended: [], just_ended: [], active_challenge: null,
};

/** Answers what the real account asks for. */
export function serveRealAccount(server: SetupServer, dashboard: Partial<typeof REAL_DASHBOARD> = {}) {
  const shown = { ...REAL_DASHBOARD, ...dashboard };
  server.use(
    http.get('*/health', () => HttpResponse.json({ sandbox: true })),
    http.get('*/api/me', () => HttpResponse.json({ authUser: { id: 'a', email: 'a@example.com', name: 'A' }, member: REAL_MEMBER, pendingRequest: null })),
    http.get('*/api/users', () => HttpResponse.json([REAL_MEMBER])),
    http.get('*/api/dashboard/personal', () => HttpResponse.json(shown)),
    http.get('*/api/groups/requests', () => HttpResponse.json({ requests: [], unclaimed_profiles: [] })),
    http.get('*/api/categories/requests', () => HttpResponse.json({ types: [], units: [] })),
    http.get('*/api/history/:month', () => HttpResponse.json(shown)),
    http.get('*/api/history', () => HttpResponse.json([])),
    http.get('*/api/categories', () => HttpResponse.json([])),
    http.get('*/api/big-goals', () => HttpResponse.json([])),
    http.get('*/api/seasons', () => HttpResponse.json({ seasons: [] })),
    http.get('*/api/daily-completions', () => HttpResponse.json({ completions: [] })),
  );
}

/** What a component inside the running app has, as of its last render. */
export interface Inside {
  practice: PracticeControls;
  signOut: () => Promise<void>;
  go: (path: string) => void;
  /** The cache the app is using: practice's own while it is on */
  cache: QueryClient;
  log: ReturnType<typeof useCreateProgress>['mutateAsync'];
}
export const inside = {} as Inside;

function Probe() {
  const now = { practice: usePractice(), signOut: useSignOut(), go: useNavigate(), cache: useQueryClient(), log: useCreateProgress().mutateAsync };
  React.useLayoutEffect(() => {
    Object.assign(inside, now);
  });
  return null;
}

function InPractice({ children }: { children: React.ReactNode }) {
  return usePractice().on ? <>{children}</> : null;
}

/** Renders the app; returns the real account's cache. */
export function renderApp(extra?: React.ReactNode): QueryClient {
  if (over) throw new Error('This test is over');
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
  render(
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
  return client;
}

/** The app, signed in and with nothing left to load. */
export async function renderSignedIn(extra?: React.ReactNode): Promise<QueryClient> {
  const client = renderApp(extra);
  await waitFor(() => expect(client.getQueryData(ME_QUERY_KEY)).toBeTruthy());
  await waitFor(() => expect(client.isFetching()).toBe(0));
  return client;
}

/** Turns practice on without the tour page. */
export async function enterPractice(chapter = NO_CHAPTER, path?: string) {
  await act(() => inside.practice.enter(chapter, path));
  expect(inside.practice.on).toBe(true);
}

/** Desktop from here on: the setup's matchMedia says no to every query, which is a phone. */
export function setDesktop(desktop: boolean) {
  vi.mocked(window.matchMedia).mockImplementation((query: string) => ({
    matches: desktop && /min-width:\s*900px/.test(query),
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}
