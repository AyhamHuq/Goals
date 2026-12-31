import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { enterPractice, inside, renderSignedIn, serveRealAccount, setDesktop } from '../../../practice/__tests__/app';
import { watchNetwork } from '../../../practice/__tests__/helpers';
import { chapters } from '../registry';
import { card, endTest, enterChapter, light, press, startChapter, startTest, stepShown, title } from './setup';

const { server, requests } = watchNetwork();
const failing = vi.hoisted(() => ({ practice: false }));
vi.mock('../../../practice/session', async (original) => {
  const real = await original<typeof import('../../../practice/session')>();
  return {
    ...real,
    startPractice: (...args: Parameters<typeof real.startPractice>) => {
      if (failing.practice) throw new Error('Failed to fetch dynamically imported module');
      return real.startPractice(...args);
    },
  };
});

beforeAll(() => server.listen());
afterAll(() => server.close());
beforeEach(() => startTest(server));
afterEach(async () => {
  failing.practice = false;
  await endTest(server);
});

const basics = chapters.find((c) => c.id === 'basics')!;
const [, goalCard, , colors, tapLog, pickAmount, closeOut, streak] = basics.steps.map((s) => s.title);
const HAD_GOALS = { last_logged_on: '2026-10-02' };

async function goTo(step: string) {
  while (title() !== step) {
    const from = title();
    await press(/^(Next|Skip this step)$/);
    await waitFor(() => expect(title()).not.toBe(from), { timeout: 4000 });
    await stepShown(title()!);
  }
}
const sheet = () => screen.queryByRole('dialog', { name: /^Log progress for/ });

it('says which step this is, and announces each one', async () => {
  await startChapter(basics);
  expect(card()).toHaveTextContent('The basics, step 1 of 8');
  expect(document.activeElement).toBe(card());
  expect(card()).toHaveAccessibleDescription(expect.stringContaining('made up'));
  await press('Next');
  await stepShown(goalCard);
  expect(card()).toHaveTextContent('The basics, step 2 of 8');
  expect(document.activeElement).toBe(card());
  // Over a sheet the member is already in a field, so the step is said without moving them
  await goTo(pickAmount);
  expect(sheet()!.contains(document.activeElement)).toBe(true);
  expect(screen.getByRole('status', { name: 'Tour' })).toHaveTextContent('The basics, step 6 of 8. Pick an amount');
});

it('dimmed parts ignore taps, the lit one does not', async () => {
  await startChapter(basics);
  await goTo(tapLog);
  await userEvent.click(screen.getByRole('button', { name: 'New goal' }));
  await userEvent.click(screen.getByRole('button', { name: /^Log progress for Move 150/ }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(title()).toBe(tapLog);
  await userEvent.click(screen.getByRole('button', { name: /^Log progress for Read 420/ }));
  await stepShown(pickAmount);
});

it('nothing on the page is tappable while a step only explains', async () => {
  await startChapter(basics);
  await goTo(goalCard);
  await userEvent.click(screen.getByRole('button', { name: /^Log progress for Read 420/ }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(title()).toBe(goalCard);
});

it.each(['Close', 'Escape'])('%s on the sheet returns to the step that opens it', async (way) => {
  await startChapter(basics);
  await goTo(pickAmount);
  if (way === 'Close') await userEvent.click(within(sheet()!).getByRole('button', { name: 'Close' }));
  else await userEvent.keyboard('{Escape}');
  await stepShown(tapLog);
  expect(light()).toBe('lit');
  // and it can be done from there
  await userEvent.click(screen.getByRole('button', { name: /^Log progress for Read 420/ }));
  await stepShown(pickAmount);
});

it('logging in the sheet moves on and really logs, here only', async () => {
  await startChapter(basics, requests);
  await goTo(pickAmount);
  const before = inside.practice.store!.data.entries.length;
  await userEvent.click(within(sheet()!).getByRole('button', { name: /^Log \d+ pages$/ }));
  await stepShown(closeOut);
  await waitFor(() => expect(sheet()).not.toBeInTheDocument());
  expect(inside.practice.store!.data.entries.length).toBe(before + 1);
  expect(document.activeElement).toBe(card());
  expect(requests).toEqual([]);
});

it("keeps the card, the sheet and what is typed in above a phone's keyboard", async () => {
  await startChapter(basics);
  await goTo(pickAmount);
  // No keyboard until the member taps the number
  expect(document.activeElement).toBe(sheet());
  const amount = within(sheet()!).getByRole('spinbutton');
  await userEvent.click(amount);
  const scrolled: Element[] = [];
  HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
    scrolled.push(this);
  };
  vi.stubGlobal('visualViewport', { scale: 1, height: window.innerHeight - 300, offsetTop: 0 });
  const root = document.documentElement.style;
  await waitFor(() => expect(root.getPropertyValue('--view-bottom')).toBe('300px'));
  expect(scrolled).toContain(amount);
  // Once: after that the member scrolls to the Log button as they like
  await new Promise((resolve) => setTimeout(resolve, 100));
  scrolled.length = 0;
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(scrolled).toEqual([]);
  Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
  // Still there for a screen reader, but out of the way
  expect(card()).toHaveAccessibleDescription(expect.stringContaining('Then tap the Log button'));
  vi.unstubAllGlobals();
  await waitFor(() => expect(root.getPropertyValue('--view-bottom')).toBe('0px'));
  await userEvent.click(screen.getByRole('button', { name: 'Leave' }));
  await waitFor(() => expect(root.getPropertyValue('--view-bottom')).toBe(''));
});

it('skipping the sheet closes it without logging', async () => {
  await startChapter(basics);
  await goTo(pickAmount);
  const before = inside.practice.store!.data.entries.length;
  await press('Skip this step');
  await stepShown(closeOut);
  expect(sheet()).not.toBeInTheDocument();
  expect(inside.practice.store!.data.entries.length).toBe(before);
});

it('Back over the sheet goes to the step that opens it, and a step already done has Next', async () => {
  await startChapter(basics);
  await goTo(tapLog);
  await userEvent.click(screen.getByRole('button', { name: /^Log progress for Read 420/ }));
  await stepShown(pickAmount);
  await userEvent.click(within(sheet()!).getByRole('button', { name: /^Log \d+ pages$/ }));
  await stepShown(closeOut);
  await press('Back');
  await stepShown(tapLog);
  expect(within(card()).getByRole('button', { name: 'Next' })).toBeInTheDocument();
  await press('Next');
  await stepShown(pickAmount);
});

it('Escape with nothing open changes nothing', async () => {
  await startChapter(basics);
  await press('Next');
  await stepShown(goalCard);
  await userEvent.keyboard('{Escape}');
  expect(title()).toBe(goalCard);
  expect(inside.practice.on).toBe(true);
});

it('wandering off to another screen comes back', async () => {
  await startChapter(basics);
  await goTo(colors);
  act(() => inside.go('/history'));
  await waitFor(() => expect(window.location.pathname).toBe('/dashboard'), { timeout: 4000 });
  await stepShown(colors);
  expect(light()).toBe('lit');
});

it("the browser's Back past the start of practice leaves it", async () => {
  await startChapter(basics);
  await act(async () => window.history.back());
  await waitFor(() => expect(inside.practice.on).toBe(false), { timeout: 4000 });
  expect(window.location.pathname).toBe('/tour');
  expect(await screen.findByRole('heading', { name: 'Take the tour' })).toBeInTheDocument();
});

it('a step that cannot find what it points at still has Next', async () => {
  await startChapter(basics);
  await goTo(colors);
  act(() => {
    // The streak pill goes away with everything that made the streak
    const { data } = inside.practice.store!;
    data.entries = [];
    data.closeOuts = [];
    void inside.cache.invalidateQueries();
  });
  await goTo(streak);
  expect(light()).toBe('lost');
  await press('Next');
  await stepShown(basics.ending.title);
}, 20_000);

it('Leave works from every step', async () => {
  await renderSignedIn();
  await screen.findByRole('heading', { name: 'Take the tour' });
  for (const step of [...basics.steps.map((s) => s.title), basics.ending.title]) {
    await enterChapter(basics);
    await goTo(step);
    await userEvent.click(screen.getByRole('button', { name: 'Leave' }));
    await waitFor(() => expect(inside.practice.on).toBe(false));
    expect(window.location.pathname).toBe('/tour');
    expect(screen.queryByRole('group', { name: 'Tour' })).not.toBeInTheDocument();
  }
}, 60_000);

it('a finished chapter keeps its tick after a reload, for this member only', async () => {
  await startChapter(basics);
  await goTo(basics.ending.title);
  await press('All chapters');
  await waitFor(() => expect(inside.practice.on).toBe(false));
  expect(await screen.findByRole('button', { name: /The basics.*Done/ })).toBeInTheDocument();
  expect(Object.keys(localStorage)).toEqual(['goals.tour.finished.real-1']);

  cleanup();
  await renderSignedIn();
  expect(await screen.findByRole('button', { name: /The basics.*Done/ })).toBeInTheDocument();
});

it('"Set your first real goal" opens the normal form on the real account', async () => {
  await startChapter(basics);
  await goTo(basics.ending.title);
  expect(screen.queryByRole('button', { name: 'Back to my goals' })).not.toBeInTheDocument();
  await press('Set your first real goal');
  // The form's own title; MUI puts the dialog's label on the box around it
  expect(await within(await screen.findByRole('dialog', {}, { timeout: 4000 })).findByText('New goal')).toBeInTheDocument();
  expect(inside.practice.on).toBe(false);
  await waitFor(() => expect(window.location.search).toBe(''));
  expect(window.location.pathname).toBe('/dashboard');
}, 20_000);

it('someone with goals goes back to them instead', async () => {
  serveRealAccount(server, HAD_GOALS);
  await renderSignedIn();
  expect(await screen.findByRole('button', { name: 'Back to my goals' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Set your first real goal' })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Start' }));
  await waitFor(() => expect(inside.practice.on).toBe(true), { timeout: 4000 });
  await stepShown(basics.steps[0].title);
  await goTo(basics.ending.title);
  await press('Back to my goals');
  await waitFor(() => expect(inside.practice.on).toBe(false));
  expect(window.location.pathname).toBe('/dashboard');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('offers the next chapter only when there is one', async () => {
  await startChapter(basics);
  await goTo(basics.ending.title);
  const next = chapters[chapters.indexOf(basics) + 1];
  const button = within(card()).queryByRole('button', { name: /^Next chapter/ });
  if (!next) return expect(button).not.toBeInTheDocument();
  await userEvent.click(button!);
  await stepShown(next.steps[0].title);
});

it('says so when practice cannot load, and stays', async () => {
  failing.practice = true;
  await renderSignedIn();
  await userEvent.click(await screen.findByRole('button', { name: 'Start' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('The tour could not be loaded. Check your connection and try again.');
  expect([inside.practice.on, window.location.pathname]).toEqual([false, '/tour']);
  failing.practice = false;
  await userEvent.click(screen.getByRole('button', { name: 'Start' }));
  await waitFor(() => expect(inside.practice.on).toBe(true), { timeout: 4000 });
});

// ── Ways in ──────────────────────────────────────────────────────────────

const openToday = async () => {
  window.history.replaceState(null, '', '/dashboard');
  await renderSignedIn();
  await screen.findAllByRole('heading', { name: 'December 15' });
};

it('Today offers the tour under its empty card to someone who never logged, and opens nothing by itself', async () => {
  await openToday();
  const box = await screen.findByRole('region', { name: 'New here?' });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  await userEvent.click(within(box).getByRole('button', { name: 'Take the tour' }));
  expect(await screen.findByRole('heading', { name: 'Take the tour' }, { timeout: 4000 })).toBeInTheDocument();
});

it('but not to someone who has logged before', async () => {
  serveRealAccount(server, { last_logged_on: '2026-10-02' });
  await openToday();
  await screen.findByText('No goals for December yet');
  expect(screen.queryByRole('region', { name: 'New here?' })).not.toBeInTheDocument();
});

it('the phone profile sheet and the sidebar have it too', async () => {
  await openToday();
  await userEvent.click(screen.getByRole('button', { name: /^Profile and settings/ }));
  await userEvent.click(await screen.findByRole('button', { name: 'Take the tour' }));
  expect(await screen.findByRole('heading', { name: 'Take the tour' }, { timeout: 4000 })).toBeInTheDocument();
  cleanup();

  setDesktop(true);
  await openToday();
  await userEvent.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'Take the tour' }));
  expect(await screen.findByRole('heading', { name: 'Take the tour' }, { timeout: 4000 })).toBeInTheDocument();
});

it('in practice, any "Take the tour" goes to the real page', async () => {
  setDesktop(true);
  await renderSignedIn();
  await enterPractice();
  await userEvent.click(within(await screen.findByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'Take the tour' }));
  await waitFor(() => expect(inside.practice.on).toBe(false));
  expect(window.location.pathname).toBe('/tour');
});
