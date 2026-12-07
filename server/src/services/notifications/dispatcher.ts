import { sendPushNotification } from '../pushService';
import type { DeliveryResult, Message } from './types';

/**
 * Sends one message to one member. Every notification in the app goes through here.
 *
 * For now this only forwards pushes to sendPushNotification. The full version checks the member's
 * category and channel switches and paused reminders, holds messages during quiet hours, enforces
 * the daily limit, claims the dedupe key in notification_log, sends the rich push payload or the
 * email, and records the outcome (see ARCHITECTURE.md, "Personalized notifications").
 */
export async function deliver(userId: string, msg: Message): Promise<DeliveryResult> {
  if (msg.channel !== 'push') return { outcome: 'no_target' };
  const { sent, failed } = await sendPushNotification(userId, msg.title, msg.body);
  if (sent > 0) return { outcome: 'sent' };
  return { outcome: failed > 0 ? 'failed' : 'no_target' };
}
