/**
 * One-click unsubscribe links for the notification emails.
 *
 * A token is `base64url("<userId>.<category>")` + "." + base64url(HMAC-SHA256 of that payload), so
 * it names a member and one category and can't be changed or made up without the secret. It has no
 * expiry: an old email's link must keep working (and all it can do is turn that email off).
 *
 * The secret is UNSUBSCRIBE_SECRET when set, else the auth secret (BETTER_AUTH_SECRET, required
 * outside development and tests). The HMAC covers a fixed prefix too, so a signature made here is
 * never valid for anything else signed with the same key.
 */
import { createHmac, timingSafeEqual } from 'crypto';
import { config } from '../../config';
import { appOrigin } from '../manageService';
import { USER_CATEGORIES } from './categories';
import type { Category } from './types';

/** What each category is called in My notifications: the footer line and the unsubscribe page use it. */
export const CATEGORY_LABEL: Readonly<Partial<Record<Category, string>>> = {
  pace: 'Pace check-ins',
  streak: 'Streak reminders',
  milestone: 'Milestones',
  family: 'Family activity',
  planning: 'Planning',
  recap: 'Weekly recap',
  welcome_back: 'Welcome back',
};

const DEV_SECRET = 'goals-dev-unsubscribe-secret'; // only ever used in development and tests

function secret(): string {
  return process.env.UNSUBSCRIBE_SECRET || config.betterAuthSecret || DEV_SECRET;
}

function mac(payload: string): Buffer {
  return createHmac('sha256', secret()).update(`unsubscribe:${payload}`).digest();
}

export function signUnsubscribe(userId: string, category: Category): string {
  if (!USER_CATEGORIES.includes(category)) throw new Error(`Cannot unsubscribe from "${category}"`);
  const payload = `${userId}.${category}`;
  return `${Buffer.from(payload).toString('base64url')}.${mac(payload).toString('base64url')}`;
}

/** The member and category a token names, or null when it is not one of ours or was changed. */
export function verifyUnsubscribe(token: string): { userId: string; category: Category } | null {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const payload = Buffer.from(parts[0], 'base64url').toString();
  const given = Buffer.from(parts[1], 'base64url');
  const expected = mac(payload);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const dot = payload.lastIndexOf('.');
  const category = payload.slice(dot + 1) as Category;
  if (dot <= 0 || !USER_CATEGORIES.includes(category)) return null;
  return { userId: payload.slice(0, dot), category };
}

/** The link in an email's footer that turns that category's email off (GET shows a confirm page). */
export function unsubscribeUrl(userId: string, category: Category): string {
  return `${appOrigin()}/api/notifications/unsubscribe?token=${signUnsubscribe(userId, category)}`;
}
