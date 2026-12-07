import webpush from 'web-push';
import { pool } from '../db/pool';
import { config } from '../config';
import { logger } from '../logger';
import { metrics } from '../metrics';
import type { PushPayload } from './notifications/types';

const log = logger.child({ module: 'push' });

export interface PushResult {
  sent: number;
  failed: number;
}

/**
 * Hosts of the real Web Push services, matched by hostname suffix. The server POSTs to the
 * stored endpoint, so accepting any URL would make it fetch attacker-chosen addresses (SSRF).
 */
const PUSH_HOST_SUFFIXES = [
  'fcm.googleapis.com', // Chrome, Edge, Android
  'android.googleapis.com',
  'push.services.mozilla.com', // Firefox (updates.push.services.mozilla.com)
  'notify.windows.com', // Edge / Windows
  'push.apple.com', // Safari (web.push.apple.com)
];

/** True only for https URLs on a known push service host (exact host or a subdomain of it). */
export function isAllowedPushEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') return false;
  const host = url.hostname.toLowerCase();
  return PUSH_HOST_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
}

function initWebPush(): typeof webpush | null {
  if (!config.vapidPublicKey || !config.vapidPrivateKey) {
    return null;
  }
  webpush.setVapidDetails(config.vapidEmail, config.vapidPublicKey, config.vapidPrivateKey);
  return webpush;
}

/**
 * Sends a title and body that opens the app. A thin wrapper over sendPushPayload, kept until
 * every caller goes through notifications/dispatcher.ts's deliver().
 */
export async function sendPushNotification(userId: string, title: string, body: string): Promise<PushResult> {
  return sendPushPayload(userId, { title, body, url: '/' });
}

/** Sends the full JSON payload (title, body, url, tag, nid, actions) to every device of a member. */
export async function sendPushPayload(userId: string, payload: PushPayload): Promise<PushResult> {
  const { title, body } = payload;
  const wp = initWebPush();
  if (!wp) {
    // No VAPID keys: nothing is sent. The body (which can name members) is only logged in development.
    log.info(
      { userId, title, ...(config.nodeEnv === 'development' ? { body } : {}) },
      'push not configured, skipping',
    );
    return { sent: 0, failed: 0 };
  }
  const json = JSON.stringify(payload);

  const result = await pool.query(
    'SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = $1',
    [userId]
  );

  let sent = 0;
  let failed = 0;

  for (const sub of result.rows) {
    // Rows stored before the endpoint allowlist existed: drop them rather than POST to them.
    if (!isAllowedPushEndpoint(sub.endpoint)) {
      await pool.query('DELETE FROM push_subscriptions WHERE id = $1', [sub.id]);
      metrics.pushSent.inc({ outcome: 'failed' });
      failed++;
      continue;
    }
    const subscription = {
      endpoint: sub.endpoint,
      keys: { p256dh: sub.p256dh, auth: sub.auth },
    };
    try {
      await wp.sendNotification(subscription, json);
      metrics.pushSent.inc({ outcome: 'sent' });
      sent++;
    } catch (err: any) {
      if (err.statusCode === 410 || err.statusCode === 404) {
        // The push service says the subscription is gone: drop it
        await pool.query('DELETE FROM push_subscriptions WHERE id = $1', [sub.id]);
        metrics.pushSent.inc({ outcome: 'expired' });
      } else {
        log.error({ err, userId, subscriptionId: sub.id }, 'push delivery failed');
        metrics.pushSent.inc({ outcome: 'failed' });
      }
      failed++;
    }
  }

  return { sent, failed };
}
