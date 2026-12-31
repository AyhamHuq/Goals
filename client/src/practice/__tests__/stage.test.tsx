import { afterAll, afterEach, beforeAll, beforeEach, expect, vi } from 'vitest';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { isPractice } from '../practiceMode';
import { bodyEnded, enterPractice, inside, it, renderSignedIn, serveRealAccount } from './app';
import { setToday, watchNetwork } from './helpers';

/*
 * The practice bar beside an open MUI sheet. jsdom has no layout and only roughly moves focus, so
 * the real proof is in a browser; these keep the pieces of it from being lost.
 */

const { server, requests } = watchNetwork();

beforeAll(() => server.listen());
afterAll(() => server.close());
beforeEach(() => {
  setToday('2026-12-15');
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

const bar = () => screen.getByRole('region', { name: 'Practice' });
const leaveButton = () => within(bar()).getByRole('button', { name: 'Leave' });

async function openLogSheet() {
  await renderSignedIn();
  await enterPractice();
  await userEvent.click(await screen.findByRole('button', { name: 'Log progress for Read 420 pages together' }));
  return screen.findByRole('dialog', { name: 'Log progress for Read 420 pages together' });
}

it('says nothing is saved, only in practice', async () => {
  await renderSignedIn();
  expect(screen.queryByText('Practice family. Nothing here is saved.')).not.toBeInTheDocument();
  await enterPractice();
  expect(bar()).toHaveTextContent('Practice family. Nothing here is saved.');
});

it('Leave goes to the real tour page, also from under an open sheet', async () => {
  await openLogSheet();
  // getByRole only finds it when no aria-hidden is on or above it
  await userEvent.click(leaveButton());
  await waitFor(() => expect(inside.practice.on).toBe(false));
  expect(window.location.pathname).toBe('/tour');
  expect(document.getElementById('practice-host')).toBeNull();
});

it('Tab goes from the sheet to the bar and back, both ways', async () => {
  const sheet = await openLogSheet();
  const save = within(sheet).getByRole('button', { name: /^Log \d+ pages$/ });
  act(() => save.focus());
  await userEvent.tab();
  expect(leaveButton()).toHaveFocus();
  await userEvent.tab();
  expect(within(sheet).getByRole('button', { name: 'Close' })).toHaveFocus();
  await userEvent.tab({ shift: true });
  expect(leaveButton()).toHaveFocus();
  await userEvent.tab({ shift: true });
  expect(save).toHaveFocus();
});

it('Escape closes the sheet from the bar too, and does nothing without one', async () => {
  const sheet = await openLogSheet();
  act(() => leaveButton().focus());
  await userEvent.keyboard('{Escape}');
  await waitFor(() => expect(sheet).not.toBeInTheDocument());
  act(() => leaveButton().focus());
  await userEvent.keyboard('{Escape}');
  expect(inside.practice.on).toBe(true);
});

it('hides Sign out, and leaves the real app as it was', async () => {
  await renderSignedIn();
  const signOut = async () => {
    await userEvent.click(await screen.findByRole('button', { name: /^Profile and settings/ }));
    await screen.findByRole('button', { name: /My notifications/ });
    const shown = screen.queryByRole('button', { name: 'Sign out' }) !== null;
    await userEvent.keyboard('{Escape}');
    return shown;
  };
  expect(await signOut()).toBe(true);
  await enterPractice();
  expect(await signOut()).toBe(false);
  await act(() => inside.practice.leave());

  // Outside practice a sheet still hides the rest of the page and keeps focus to itself
  await userEvent.click(await screen.findByRole('button', { name: /^Profile and settings/ }));
  await screen.findByRole('button', { name: 'Sign out' });
  const outsider = document.body.appendChild(document.createElement('button'));
  act(() => outsider.focus());
  expect(outsider).not.toHaveFocus();
  outsider.remove();
  expect(requests.length).toBeGreaterThan(0);
});
