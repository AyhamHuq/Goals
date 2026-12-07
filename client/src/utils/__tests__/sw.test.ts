import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, vi, beforeEach } from 'vitest';

// public/sw.js is a plain script, so run it against a fake service worker scope and fire its events.
const source = readFileSync(resolve(__dirname, '../../../public/sw.js'), 'utf8');
const ORIGIN = 'https://goals.example.com';

type Handler = (event: Record<string, unknown>) => void;

interface FakeClient {
  url: string;
  focus: ReturnType<typeof vi.fn>;
  navigate: ReturnType<typeof vi.fn>;
}

function makeClient(url: string): FakeClient {
  const c: FakeClient = { url, focus: vi.fn(), navigate: vi.fn() };
  c.focus.mockResolvedValue(c);
  c.navigate.mockResolvedValue(c);
  return c;
}

function setup(windows: FakeClient[] = []) {
  const handlers: Record<string, Handler> = {};
  const showNotification = vi.fn().mockResolvedValue(undefined);
  const subscribe = vi.fn();
  const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ publicKey: 'AQAB' }) });
  const clients = { matchAll: vi.fn().mockResolvedValue(windows), openWindow: vi.fn().mockResolvedValue(null) };
  const self = {
    addEventListener: (type: string, fn: Handler) => {
      handlers[type] = fn;
    },
    registration: { showNotification, pushManager: { subscribe } },
    location: { origin: ORIGIN },
  };
  new Function('self', 'clients', 'fetch', source)(self, clients, fetchMock);

  /** Fires an event and waits for whatever it handed to waitUntil */
  async function fire(type: string, event: Record<string, unknown>) {
    const waits: Promise<unknown>[] = [];
    handlers[type]({ ...event, waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
  }
  return { fire, showNotification, subscribe, fetchMock, clients, handlers };
}

const payload = {
  title: 'Reading: 12 pages keeps you on pace',
  body: "You're 4 pages behind",
  url: '/?log=g1&amount=12',
  tag: 'pace',
  nid: 'n-1',
  actions: [
    { action: 'log', title: 'Log 12 pages' },
    { action: 'snooze', title: 'Remind me at 9' },
  ],
};

function click(data: unknown, action = '') {
  return { action, notification: { data, close: vi.fn() } };
}

describe('sw.js push', () => {
  it('shows the payload with its tag and actions, and keeps url and nid in data', async () => {
    const t = setup();
    await t.fire('push', { data: { json: () => payload } });
    const [title, options] = t.showNotification.mock.calls[0];
    expect(title).toBe(payload.title);
    expect(options).toMatchObject({
      body: payload.body,
      tag: 'pace',
      actions: payload.actions,
      data: { url: '/?log=g1&amount=12', nid: 'n-1' },
    });
  });

  it('falls back to a generic reminder for a push without a payload', async () => {
    const t = setup();
    await t.fire('push', { data: null });
    expect(t.showNotification.mock.calls[0][0]).toBe('Goal Tracker');
    expect(t.showNotification.mock.calls[0][1].body).toBe('Time to log your progress!');
  });

  it('falls back when the payload is not valid JSON', async () => {
    const t = setup();
    await t.fire('push', {
      data: {
        json: () => {
          throw new Error('bad');
        },
      },
    });
    expect(t.showNotification.mock.calls[0][0]).toBe('Goal Tracker');
  });

  it('still shows notifications from the older { title, body } payloads', async () => {
    const t = setup();
    await t.fire('push', { data: { json: () => ({ title: 'Nudge', body: 'Ayham nudged you' }) } });
    const [title, options] = t.showNotification.mock.calls[0];
    expect(title).toBe('Nudge');
    expect(options.actions).toEqual([]);
    expect(options.data.url).toBe('/');
  });
});

describe('sw.js notificationclick', () => {
  it('opens the app at the url and records the open', async () => {
    const t = setup();
    const event = click({ url: '/?log=g1&amount=12', nid: 'n-1' });
    await t.fire('notificationclick', event);
    expect(event.notification.close).toHaveBeenCalled();
    expect(t.clients.openWindow).toHaveBeenCalledWith('/?log=g1&amount=12');
    expect(t.fetchMock).toHaveBeenCalledWith('/api/notifications/n-1/opened', expect.objectContaining({ method: 'POST', credentials: 'include' }));
  });

  it('focuses an open app window and navigates it instead of opening another', async () => {
    const win = makeClient(`${ORIGIN}/history`);
    const t = setup([makeClient('https://elsewhere.example.com/'), win]);
    await t.fire('notificationclick', click({ url: '/?log=g1&amount=12', nid: 'n-1' }));
    expect(win.focus).toHaveBeenCalled();
    expect(win.navigate).toHaveBeenCalledWith(`${ORIGIN}/?log=g1&amount=12`);
    expect(t.clients.openWindow).not.toHaveBeenCalled();
  });

  it('opens a new window when navigating the existing one fails', async () => {
    const win = makeClient(`${ORIGIN}/`);
    win.navigate.mockRejectedValue(new Error('nope'));
    const t = setup([win]);
    await t.fire('notificationclick', click({ url: '/?log=g1', nid: 'n-1' }));
    expect(t.clients.openWindow).toHaveBeenCalledWith('/?log=g1');
  });

  it('never leaves the app origin', async () => {
    const t = setup();
    await t.fire('notificationclick', click({ url: 'https://evil.example.com/steal', nid: 'n-1' }));
    expect(t.clients.openWindow).toHaveBeenCalledWith('/');
  });

  it('opens Today when there is no url', async () => {
    const t = setup();
    await t.fire('notificationclick', click(undefined));
    expect(t.clients.openWindow).toHaveBeenCalledWith('/');
    expect(t.fetchMock).not.toHaveBeenCalled();
  });

  it('the log action opens the url', async () => {
    const t = setup();
    await t.fire('notificationclick', click({ url: '/?log=g1&amount=12', nid: 'n-1' }, 'log'));
    expect(t.clients.openWindow).toHaveBeenCalledWith('/?log=g1&amount=12');
  });

  it('the snooze action posts a snooze and does not open the app', async () => {
    const t = setup();
    await t.fire('notificationclick', click({ url: '/?log=g1', nid: 'n-1' }, 'snooze'));
    expect(t.fetchMock).toHaveBeenCalledTimes(1);
    expect(t.fetchMock).toHaveBeenCalledWith('/api/notifications/n-1/snooze', expect.objectContaining({ method: 'POST', credentials: 'include' }));
    expect(t.clients.openWindow).not.toHaveBeenCalled();
  });

  it('ignores a failed opened call', async () => {
    const t = setup();
    t.fetchMock.mockRejectedValue(new Error('offline'));
    await expect(t.fire('notificationclick', click({ url: '/', nid: 'n-1' }))).resolves.toBeUndefined();
    expect(t.clients.openWindow).toHaveBeenCalled();
  });
});

describe('sw.js pushsubscriptionchange', () => {
  beforeEach(() => vi.clearAllMocks());

  it('re-subscribes with the VAPID key and sends the new subscription to the server', async () => {
    const t = setup();
    t.subscribe.mockResolvedValue({
      toJSON: () => ({ endpoint: 'https://push.example/new', keys: { p256dh: 'p', auth: 'a' } }),
    });
    await t.fire('pushsubscriptionchange', {});
    expect(t.fetchMock.mock.calls[0][0]).toBe('/api/push/vapid-public-key');
    expect(t.subscribe).toHaveBeenCalledWith(expect.objectContaining({ userVisibleOnly: true }));
    const [url, init] = t.fetchMock.mock.calls[1];
    expect(url).toBe('/api/push/subscribe');
    expect(init).toMatchObject({ method: 'POST', credentials: 'include' });
    expect(JSON.parse(init.body)).toEqual({
      subscription: { endpoint: 'https://push.example/new', keys: { p256dh: 'p', auth: 'a' } },
    });
  });

  it('swallows failures', async () => {
    const t = setup();
    t.fetchMock.mockRejectedValue(new Error('offline'));
    await expect(t.fire('pushsubscriptionchange', {})).resolves.toBeUndefined();
  });
});
