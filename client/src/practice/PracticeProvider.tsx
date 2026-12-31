import React, { useCallback, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { MeResponse } from '../api/auth';
import { ME_QUERY_KEY } from '../hooks/useMe';
import { PracticeContext } from './PracticeContext';
import type { PracticeControls, Visitor } from './PracticeContext';
import { setPractice } from './practiceMode';
import { PracticeStage } from './PracticeStage';
import type { PracticeSession } from './session';

const START = '/dashboard';
/** Where Leave goes: the chapters, in the real account */
const TOUR = '/tour';

interface Running {
  session: PracticeSession;
  client: QueryClient;
  visitor: Visitor;
}

/** A cache for one practice session. Its answers come from memory, so being offline does not matter. */
function practiceClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: 30_000, networkMode: 'always' },
      mutations: { networkMode: 'always' },
    },
  });
}

/** Where we are in the browser's history, as react-router counts it. */
const historyIndex = (): number => (window.history.state as { idx?: number } | null)?.idx ?? 0;

/** Adds a page to the history while no router is mounted; the next one starts on it. */
const pushPath = (path: string) => window.history.pushState({ idx: historyIndex() + 1 }, '', path);

/** Steps back over the pages opened in practice, so the Back button never returns to one. */
function goBackTo(index: number): Promise<void> {
  const steps = historyIndex() - index;
  if (steps <= 0) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      window.removeEventListener('popstate', done);
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(done, 500); // in case the browser does not say
    window.addEventListener('popstate', done);
    window.history.go(-steps);
  });
}

/** Lets calls already made be answered: the practice family answers at once, without timers. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * Runs the app on the real account or, between enter and leave, on the practice family with a cache
 * of its own. Everything inside (including the router) is unmounted before switching and mounted
 * again after, so nothing on screen or in memory crosses over. Whether practice is on is kept
 * nowhere else, so a reload is always back in the real account.
 */
export function PracticeProvider({ client, children }: { client: QueryClient; children: React.ReactNode }) {
  const [running, setRunning] = useState<Running | null>(null);
  const [switching, setSwitching] = useState(false);
  const current = useRef<Running | null>(null);
  const busy = useRef(false);
  /** The history page practice was entered from */
  const enteredFrom = useRef(0);

  /**
   * Takes the app off the screen, does `swap`, and puts it back on what that returns (or where it
   * was, should that fail). `swap` turns practice on or off as its last step.
   */
  const swapApp = useCallback(async (swap: () => Promise<Running | null>) => {
    flushSync(() => setSwitching(true));
    try {
      await settle();
      current.current?.client.clear();
      current.current = await swap();
    } finally {
      flushSync(() => {
        setRunning(current.current);
        setSwitching(false);
      });
    }
  }, []);

  const enter = useCallback(
    async (chapter: string, path = START, hasGoals = false) => {
      if (busy.current) return;
      busy.current = true;
      try {
        const { startPractice } = await import('./session');
        // The profile as last seen: an admin's too, though in practice everyone is a member
        const member = client.getQueryData<MeResponse>(ME_QUERY_KEY)?.member;
        const session = startPractice(chapter, member ?? null);
        const practice = practiceClient();
        const visitor = current.current?.visitor ?? { id: member?.id ?? null, hasGoals };
        // What a relative or the admin does shows at once; the member's own actions refresh the
        // screens the way they do in the real app
        session.store.on(({ by }) => {
          if (by !== session.store.meId) void practice.invalidateQueries();
        });
        await swapApp(async () => {
          if (!current.current) {
            enteredFrom.current = historyIndex();
            // A retry still to come would be answered by the practice family
            await client.cancelQueries();
          }
          pushPath(path);
          setPractice(session.adapter, session.chapter);
          return { session, client: practice, visitor };
        });
      } finally {
        busy.current = false;
      }
    },
    [client, swapApp],
  );

  const leave = useCallback(
    async (path = START) => {
      if (busy.current || !current.current) return;
      busy.current = true;
      try {
        await swapApp(async () => {
          await goBackTo(enteredFrom.current);
          // Practice started from the tour page and goes back to it: one page, not two
          if (window.location.pathname + window.location.search !== path) pushPath(path);
          setPractice(null);
          return null;
        });
        // Anything waiting for a connection when practice began
        void client.resumePausedMutations();
      } finally {
        busy.current = false;
      }
    },
    [client, swapApp],
  );

  const controls = useMemo<PracticeControls>(
    () => ({
      on: running !== null,
      chapter: running?.session.chapter ?? null,
      store: running?.session.store ?? null,
      family: running?.session.family ?? null,
      visitor: running?.visitor ?? null,
      enter,
      leave,
    }),
    [running, enter, leave],
  );

  const shown = running?.client ?? client;
  return (
    <PracticeContext.Provider value={controls}>
      {!switching && (
        <QueryClientProvider client={shown}>
          {running ? <PracticeStage onLeave={() => void leave(TOUR)}>{children}</PracticeStage> : children}
        </QueryClientProvider>
      )}
    </PracticeContext.Provider>
  );
}
