import { config } from '../config';

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

const RESEND_URL = 'https://api.resend.com/emails';

/** "alice@example.com" -> "a***@example.com": enough to recognise in a log, not to harvest. */
export function maskEmail(address: string): string {
  const at = address.lastIndexOf('@');
  if (at < 0) return '***';
  const local = address.slice(0, at);
  const domain = address.slice(at);
  return `${local ? local[0] : ''}***${domain}`;
}

/**
 * Sends a transactional email through Resend's REST API (no SDK, just fetch).
 *
 * Email is optional. Without RESEND_API_KEY and EMAIL_FROM this only logs the (masked) recipient
 * and subject, plus the text body in development only, so reset links can be clicked locally and
 * never end up in production logs.
 * It never throws: a failed email must not fail the request that triggered it.
 */
export async function sendEmail({ to, subject, html, text }: EmailMessage): Promise<void> {
  if (!config.emailEnabled) {
    console.log(`[email] not configured, skipping "${subject}" to ${maskEmail(to)}`);
    if (config.nodeEnv === 'development') console.log(`[email] ${text}`);
    return;
  }

  try {
    const res = await fetch(RESEND_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ from: config.emailFrom, to: [to], subject, html, text }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      console.error(`[email] Resend rejected "${subject}" to ${maskEmail(to)}: ${res.status} ${detail}`);
    }
  } catch (err) {
    console.error(`[email] failed to send "${subject}" to ${maskEmail(to)}:`, err);
  }
}
