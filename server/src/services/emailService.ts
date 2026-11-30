import { config } from '../config';

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

const RESEND_URL = 'https://api.resend.com/emails';

/**
 * Sends a transactional email through Resend's REST API (no SDK, just fetch).
 *
 * Email is optional. Without RESEND_API_KEY and EMAIL_FROM this only logs the recipient and
 * subject (plus the text body in development, so reset links can be clicked locally).
 * It never throws: a failed email must not fail the request that triggered it.
 */
export async function sendEmail({ to, subject, html, text }: EmailMessage): Promise<void> {
  if (!config.emailEnabled) {
    console.log(`[email] not configured, skipping "${subject}" to ${to}`);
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
      console.error(`[email] Resend rejected "${subject}" to ${to}: ${res.status} ${detail}`);
    }
  } catch (err) {
    console.error(`[email] failed to send "${subject}" to ${to}:`, err);
  }
}
