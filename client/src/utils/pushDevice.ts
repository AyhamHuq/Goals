import { getVapidPublicKey, subscribeUser, unsubscribeUser } from '../api/push';
import { practiceMemory } from '../practice/practiceMode';
import { subscribeToPush, unsubscribeFromPush } from './pushNotifications';

// In the practice family this device is a phone with push on. Turning it off and on again is only
// remembered there: the browser is not asked and the real subscription is not touched.
const PRACTICE_PUSH_OFF = 'push-off';

/** Can this browser receive web push at all? (iOS only can once the app is on the Home Screen.) */
export function pushSupported(): boolean {
  if (practiceMemory()) return true;
  return 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window;
}

export function isIos(): boolean {
  const ua = navigator.userAgent;
  // iPadOS 13+ reports itself as a Mac with a touch screen
  return /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

/** Running as an installed app (Home Screen on iOS), not in a browser tab. */
export function isStandalone(): boolean {
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return iosStandalone || (typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches);
}

/** iPhone or iPad in Safari: push only works once Goals is added to the Home Screen. */
export function needsHomeScreen(): boolean {
  if (practiceMemory()) return false;
  return isIos() && !isStandalone();
}

/** Does this browser already have a push subscription? */
export async function hasDeviceSubscription(): Promise<boolean> {
  const practice = practiceMemory();
  if (practice) return !practice.has(PRACTICE_PUSH_OFF);
  if (!pushSupported()) return false;
  try {
    const reg = await navigator.serviceWorker.ready;
    return Boolean(await reg.pushManager.getSubscription());
  } catch {
    return false;
  }
}

export type EnableResult = { ok: true } | { ok: false; reason: 'unsupported' | 'denied' | 'failed' };

/** Asks permission and registers this device with the server. */
export async function enableDevice(): Promise<EnableResult> {
  const practice = practiceMemory();
  if (practice) {
    practice.delete(PRACTICE_PUSH_OFF);
    return { ok: true };
  }
  if (!pushSupported()) return { ok: false, reason: 'unsupported' };
  const reg = await navigator.serviceWorker.ready;
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return { ok: false, reason: 'denied' };
  const subscription = await subscribeToPush(reg, await getVapidPublicKey());
  if (!subscription) return { ok: false, reason: 'failed' };
  await subscribeUser(subscription);
  return { ok: true };
}

/** Removes this device's subscription (here and on the server). */
export async function disableDevice(): Promise<void> {
  const practice = practiceMemory();
  if (practice) {
    practice.set(PRACTICE_PUSH_OFF, '1');
    return;
  }
  const reg = await navigator.serviceWorker?.ready;
  const subscription = await reg?.pushManager.getSubscription();
  if (reg && subscription) {
    await unsubscribeFromPush(reg);
    await unsubscribeUser(subscription.endpoint);
  }
}
