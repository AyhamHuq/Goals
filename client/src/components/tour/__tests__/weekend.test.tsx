import { afterAll, afterEach, beforeAll, beforeEach, expect, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { it } from '../../../practice/__tests__/app';
import { setToday, watchNetwork } from '../../../practice/__tests__/helpers';
import logging from '../chapters/logging';
import { endTest, press, startChapter, startTest, stepShown, title } from './setup';

/* The week on Today starts on a Sunday: then yesterday is in the week before, and on a Saturday tomorrow is in the next. */

const { server } = watchNetwork();
beforeAll(() => server.listen());
afterAll(() => server.close());
beforeEach(() => startTest(server));
afterEach(() => endTest(server));

it.each([
  { today: '2026-12-13', step: 'Missed a day? Pick it here', day: 'December 12' },
  { today: '2026-12-12', step: 'Look ahead', day: 'December 18' },
])('on $today "$step" still finds its day', async ({ today, step, day }) => {
  vi.useRealTimers();
  setToday(today);
  await startChapter(logging);
  for (const { title: at } of logging.steps) {
    await stepShown(at);
    await press(/^(Next|Skip this step)$/);
    await waitFor(() => expect(title()).not.toBe(at));
    if (at === step) break;
  }
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(day);
});
