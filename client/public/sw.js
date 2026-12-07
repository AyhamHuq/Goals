// Service worker: shows pushes and routes taps. The payload shape is the server's PushPayload
// (see "Personalized notifications" in ARCHITECTURE.md): { title, body, url, tag, nid, actions }.

const FALLBACK = { title: 'Goal Tracker', body: 'Time to log your progress!' };

function readPayload(event) {
  try {
    const data = event.data && event.data.json();
    if (data && typeof data === 'object' && typeof data.title === 'string') return data;
  } catch (_) {
    // not JSON: use the fallback
  }
  return FALLBACK;
}

/** A path inside this app, or '/' for anything else (another origin, a bad url, nothing). */
function safeUrl(url, origin) {
  if (typeof url !== 'string') return '/';
  try {
    const parsed = new URL(url, origin);
    if (parsed.origin === origin) return parsed.pathname + parsed.search + parsed.hash;
  } catch (_) {
    // fall through
  }
  return '/';
}

function postJson(path, body) {
  return fetch(path, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => undefined);
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

/** Focus an open app window and send it to `path`, or open one. */
async function openApp(path) {
  const origin = self.location.origin;
  try {
    const windows = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = windows.find((w) => {
      try {
        return new URL(w.url).origin === origin;
      } catch (_) {
        return false;
      }
    });
    if (open) {
      const focused = (await open.focus()) || open;
      await focused.navigate(origin + path);
      return;
    }
  } catch (_) {
    // fall back to a new window
  }
  await clients.openWindow(path);
}

self.addEventListener('push', (event) => {
  const data = readPayload(event);
  const actions = Array.isArray(data.actions)
    ? data.actions.filter((a) => a && typeof a.action === 'string' && typeof a.title === 'string')
    : [];
  const options = {
    body: data.body,
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    actions,
    data: { url: typeof data.url === 'string' ? data.url : '/', nid: data.nid },
  };
  // A tag makes a newer notification of the same kind replace the older one
  if (typeof data.tag === 'string') options.tag = data.tag;
  event.waitUntil(self.registration.showNotification(data.title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const nid = data.nid ? encodeURIComponent(data.nid) : null;

  // "Remind me later" works without opening the app
  if (event.action === 'snooze' && nid) {
    event.waitUntil(postJson(`/api/notifications/${nid}/snooze`));
    return;
  }

  const path = safeUrl(data.url, self.location.origin);
  const work = [openApp(path)];
  if (nid) work.push(postJson(`/api/notifications/${nid}/opened`));
  event.waitUntil(Promise.all(work));
});

// The browser rotated or dropped the push subscription: subscribe again and tell the server.
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    (async () => {
      const res = await fetch('/api/push/vapid-public-key', { credentials: 'include' });
      const { publicKey } = await res.json();
      const subscription = await self.registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });
      const json = subscription.toJSON();
      await postJson('/api/push/subscribe', {
        subscription: { endpoint: json.endpoint, keys: { p256dh: json.keys && json.keys.p256dh, auth: json.keys && json.keys.auth } },
      });
    })().catch(() => undefined),
  );
});
