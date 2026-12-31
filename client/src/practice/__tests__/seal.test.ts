import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as auth from '../../api/auth';
import * as bigGoals from '../../api/bigGoals';
import * as categories from '../../api/categories';
import apiClient, { setAuthLostHandler } from '../../api/client';
import * as completions from '../../api/dailyCompletions';
import * as dashboard from '../../api/dashboard';
import * as goals from '../../api/goals';
import * as groups from '../../api/groups';
import * as history from '../../api/history';
import * as likes from '../../api/likes';
import * as notifications from '../../api/notifications';
import * as progress from '../../api/progress';
import * as seasons from '../../api/seasons';
import * as users from '../../api/users';
import { readDismissal, writeDismissal } from '../../utils/dismissals';
import { reportError, resetErrorReporter } from '../../utils/errorReporter';
import { disableDevice, enableDevice, hasDeviceSubscription, needsHomeScreen, pushSupported } from '../../utils/pushDevice';
import { practiceAdapterFor } from '../adapter';
import { shiftDay } from '../data';
import type { Family } from '../family';
import { dropPracticeLink, isPractice, setPractice } from '../practiceMode';
import { setToday, watchNetwork, wholeFamily } from './helpers';

/**
 * With practice on, nothing may reach the network, by any way out of the app. One thing is let
 * through on purpose: the report of a screen that crashed.
 */

const { server, requests } = watchNetwork();
const TODAY = '2026-12-15';
const MONTH = '2026-12';
const authLost = vi.fn();
let f: Family;
let me: string;

beforeAll(() => server.listen());
afterAll(() => server.close());
beforeEach(() => {
  setToday(TODAY);
  f = wholeFamily();
  me = f.people.me;
  setPractice(practiceAdapterFor(f.store), 'basics');
  setAuthLostHandler(authLost);
  authLost.mockReset();
  requests.length = 0;
});
afterEach(() => {
  setPractice(null);
  setAuthLostHandler(null);
  resetErrorReporter();
  localStorage.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const goalInput = (over: Partial<goals.CreateGoalInput> = {}): goals.CreateGoalInput => ({
  user_id: me, category_id: f.types.reading, title: 'Read more', target_value: 100, unit: 'pages', frequency_type: 'total', period_key: MONTH, ...over,
});

describe('what a member\'s screens call is answered', () => {
  afterEach(() => {
    expect(requests).toEqual([]);
  });

  it('who is signed in, and the family', async () => {
    expect(await auth.getMe()).toMatchObject({ member: { id: me, display_name: 'Test Person', role: 'member' }, pendingRequest: null });
    expect(await users.getUsers()).toHaveLength(4);
    await users.touchUser(me, 'Europe/Lisbon');
    expect(await users.updatePreferences(me, { reminder_hour: 9 })).toMatchObject({ id: me, reminder_hour: 9 });
    const group = await groups.getCurrentGroup();
    expect(group.members.map((m) => m.role)).toEqual(['member', 'admin', 'member', 'member']);
    expect(group).not.toHaveProperty('invite_code');
  });

  it('goal types and seasons', async () => {
    const types = await categories.getCategories(f.store.data.group.id);
    expect(types.map((t) => t.name)).toEqual(['Reading', 'Fitness', 'Languages', 'Mindfulness', 'Weight']);
    expect(types[0].units[0]).toMatchObject({ name: 'pages', is_main: true, to_base: 1 });
    const proposed = await categories.proposeGoalType({ name: 'Chess', icon: 'star', goal_type: 'accumulation', units: [{ name: 'games' }] });
    expect(proposed).toMatchObject({ status: 'pending', category: { name: 'Chess', units: [{ name: 'games' }] } });
    expect(await categories.proposeUnit(f.types.reading, { name: 'poems', to_base: 2 })).toMatchObject({ status: 'pending', unit: { name: 'poems' } });
    expect((await seasons.getSeasons())[0].goal_count).toBe(4);
  });

  it('dashboards', async () => {
    expect((await dashboard.getPersonalDashboard(me, MONTH, TODAY)).goals).toHaveLength(4);
    expect((await dashboard.getPersonalDashboard(f.people.basil, MONTH)).goals).toHaveLength(2);
    expect((await dashboard.getGroupDashboard(f.store.data.group.id, MONTH, TODAY)).users).toHaveLength(4);
    expect((await dashboard.getGroupCompare(f.types.reading, MONTH, TODAY)).days).toBe(15);
    expect((await dashboard.getGroupCompare(f.types.reading, { seasonId: f.season }, TODAY)).days).toBe(21);
  });

  it('goals', async () => {
    const before = (await goals.getGoals(me, MONTH)).length;
    const made = await goals.createGoal(goalInput());
    expect(await goals.getGoals(me, MONTH)).toHaveLength(before + 1);
    expect(await goals.updateGoal(made.id, { target_value: 150 })).toMatchObject({ id: made.id, target_value: 150 });
    await goals.deleteGoal(made.id);
    expect(await goals.getGoals(me, MONTH)).toHaveLength(before);
    expect((await goals.getRecentPace(f.types.reading)).per_day).toBeGreaterThan(5);
    await goals.deleteGoal(f.goals.mindfulness);
    const [last] = (await goals.getGoals(me, '2026-11')).filter((g) => g.category_id === f.types.mindfulness);
    expect(await goals.carryOverGoals([{ from_goal_id: last.id, target_value: 8 }])).toMatchObject([{ period_key: MONTH, target_value: 8 }]);
    expect(await goals.copyFromPrevious({ user_id: me, from_period_key: '2026-10', to_period_key: '2027-01' })).toEqual({ copied: 2 });
  });

  it('logging', async () => {
    const entry = await progress.createProgress({ goal_id: f.goals.reading, value: 12, logged_for: TODAY });
    expect((await progress.getProgress(f.goals.reading))[0].id).toBe(entry.id);
    expect(await progress.updateProgress(entry.id, { value: 15 })).toMatchObject({ value: 15 });
    await progress.deleteProgress(entry.id);
    expect((await progress.getProgress(f.goals.reading)).map((e) => e.id)).not.toContain(entry.id);
    await completions.markDayComplete(TODAY);
    expect(await completions.getDayCompletions(me, TODAY, TODAY)).toEqual([TODAY]);
    await completions.unmarkDayComplete(TODAY);
    expect(await completions.getDayCompletions(me, TODAY, TODAY)).toEqual([]);
  });

  it('cheers', async () => {
    const theirs = f.store.data.goals.find((g) => g.user_id === f.people.clover)!.id;
    expect(await likes.likeGoal(theirs, TODAY)).toEqual({ like_count: 1, liked_by: [me] });
    expect((await likes.fetchGoalLikes(theirs)).likes_by_date[TODAY]).toEqual([me]);
    expect(await likes.unlikeGoal(theirs, TODAY)).toEqual({ like_count: 0, liked_by: [] });
  });

  it('big goals', async () => {
    expect(await bigGoals.getBigGoals(me)).toMatchObject([{ id: f.bigGoal, goal_count: 1 }]);
    expect((await bigGoals.getBigGoal(f.bigGoal, TODAY)).goals.map((g) => g.id)).toEqual([f.goals.language]);
    const made = await bigGoals.createBigGoal({ title: 'A shelf a year', note: null, target_date: null, goals: [goalInput()] });
    expect(made).toMatchObject({ goal_count: 1, achieved_on: null });
    expect(await bigGoals.updateBigGoal(made.id, { achieved_on: TODAY })).toMatchObject({ achieved_on: TODAY });
    await bigGoals.deleteBigGoal(made.id);
    expect(await bigGoals.getBigGoals(me)).toHaveLength(1);
  });

  it('history', async () => {
    const periods = await history.getHistoryPeriods(me);
    expect(periods.slice(0, 3)).toEqual(['2026-12', '2026-11', '2026-10']);
    expect(await history.getHistoryDetail(me, '2026-10')).toMatchObject({ selected_day: '2026-10-31', goals: { length: 2 } });
  });

  it('notifications', async () => {
    expect(await notifications.getNotificationPreferences()).toMatchObject({ quiet_start: 22 });
    const changed = await notifications.updateNotificationPreferences({ quiet_start: 21, channels: { pace: { push: false } } });
    expect(changed).toMatchObject({ quiet_start: 21, quiet_end: 7, channels: { pace: { push: false, email: false }, streak: { push: true } } });
    expect(await notifications.sendTestNotification()).toBe('sent');
  });
});

describe('everything else is refused here', () => {
  const beacon = vi.fn(() => true);
  beforeEach(() => {
    beacon.mockClear();
    Object.defineProperty(navigator, 'sendBeacon', { value: beacon, configurable: true });
  });

  it('an unknown call: 404, without an error report or a lost session', async () => {
    for (const call of [apiClient.get('/nowhere'), apiClient.get('/manage/overview'), apiClient.post('/push/subscribe', {}), apiClient.post('/claims/abc')]) {
      await expect(call).rejects.toMatchObject({ isAxiosError: true, response: { status: 404, data: { error: 'Not part of the practice family' } } });
    }
    expect([requests, authLost.mock.calls, beacon.mock.calls]).toEqual([[], [], []]);
  });

  it('every call the app has, whatever it is given', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const modules = import.meta.glob<Record<string, unknown>>('../../api/*.ts', { eager: true });
    const calls = Object.values(modules).flatMap((m) => Object.entries(m)).filter(
      (e): e is [string, (...args: unknown[]) => unknown] => typeof e[1] === 'function' && !['default', 'setAuthLostHandler'].includes(e[0]),
    );
    expect(calls.length).toBeGreaterThan(60);
    for (const [name, call] of calls) {
      const status = await Promise.resolve()
        .then(() => call('x', 'x', 'x'))
        .then(() => 200, (err) => (err.isAxiosError ? err.response?.status : 'stopped before calling'));
      expect([200, 400, 404, 409, 'stopped before calling'], name).toContain(status);
    }
    expect([requests, authLost.mock.calls, beacon.mock.calls]).toEqual([[], [], []]);
  });

  it('a rule broken: the server\'s own answer', async () => {
    const early = progress.createProgress({ goal_id: f.goals.reading, value: 1, logged_for: shiftDay(TODAY, -40) });
    await expect(early).rejects.toMatchObject({ response: { status: 400, data: { error: 'outside_goal_dates' } } });
  });
});

describe('what does not go through apiClient', () => {
  it('push on this device is a pretend switch', async () => {
    expect([pushSupported(), needsHomeScreen(), await hasDeviceSubscription()]).toEqual([true, false, true]);
    await disableDevice();
    expect(await hasDeviceSubscription()).toBe(false);
    expect(await enableDevice()).toEqual({ ok: true });
    expect(await hasDeviceSubscription()).toBe(true);
    expect(requests).toEqual([]);
    setPractice(null);
    expect(await hasDeviceSubscription()).toBe(false); // the real one: jsdom has no push
  });

  it('dismissals are not kept on the device', () => {
    writeDismissal('goals.newMonth.dismissed.real', '2026-12');
    setPractice(practiceAdapterFor(f.store), 'basics');
    expect(readDismissal('goals.newMonth.dismissed.real')).toBeNull();
    writeDismissal('goals.newMonth.dismissed.practice-1', '2026-12');
    expect(readDismissal('goals.newMonth.dismissed.practice-1')).toBe('2026-12');
    expect(localStorage.getItem('goals.newMonth.dismissed.practice-1')).toBeNull();
    setPractice(null);
    expect(readDismissal('goals.newMonth.dismissed.practice-1')).toBeNull();
  });

  it('a crashed screen sends its report, past the practice adapter, and nothing else', async () => {
    // Without a beacon it goes out by fetch, where it can be seen
    Object.defineProperty(navigator, 'sendBeacon', { value: undefined, configurable: true });
    reportError({ kind: 'error', message: 'boom' });
    reportError({ kind: 'unhandledrejection', message: 'boom' });
    reportError({ kind: 'api', message: 'boom', status: 500 });
    reportError({ kind: 'render', message: 'boom' });
    await vi.waitFor(() => expect(requests).toEqual(['POST /api/client-errors']));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(requests).toEqual(['POST /api/client-errors']);
  });
});

describe('the edges', () => {
  it('real calls go out again once it is off', async () => {
    setPractice(null);
    expect(isPractice()).toBe(false);
    expect(await auth.getMe()).toEqual({ real: true });
    expect(requests).toEqual(['GET /api/me']);
  });

  it('a real call belongs to the side it was made on, and cannot sign the practice member out', async () => {
    setPractice(null);
    const real = apiClient.get('/goals', {
      adapter: async (config) => {
        setPractice(practiceAdapterFor(f.store), 'basics');
        const { AxiosError } = await import('axios');
        throw new AxiosError('gone', '401', config, null, { status: 401, statusText: '', headers: {}, config, data: {} });
      },
    });
    await expect(real).rejects.toMatchObject({ response: { status: 401 } });
    expect(authLost).not.toHaveBeenCalled();
  });

  it('answers are copies: a cached one does not change with the store', async () => {
    const before = await dashboard.getPersonalDashboard(me, MONTH, TODAY);
    const entries = await progress.getProgress(f.goals.reading);
    await progress.updateProgress(entries[0].id, { value: 99 });
    expect(entries[0].value).not.toBe(99);
    expect(await dashboard.getPersonalDashboard(me, MONTH, TODAY)).not.toEqual(before);
  });

  it('drops a practice id from the address after a reload, and leaves real ones', () => {
    window.history.replaceState({ idx: 3 }, '', '/dashboard?goal=practice-12');
    dropPracticeLink();
    expect([window.location.pathname, window.location.search, window.history.state]).toEqual(['/dashboard', '', { idx: 3 }]);
    window.history.replaceState(null, '', '/dashboard?goal=abc');
    dropPracticeLink();
    expect(window.location.search).toBe('?goal=abc');
    window.history.replaceState(null, '', '/');
  });
});
