import { config } from '../config';
import { logger } from '../logger';
import { metrics } from '../metrics';

const log = logger.child({ module: 'email' });

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** A one-click unsubscribe link (RFC 8058): sent as List-Unsubscribe headers, so mail apps show an Unsubscribe button */
  listUnsubscribeUrl?: string;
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
export async function sendEmail({ to, subject, html, text, listUnsubscribeUrl }: EmailMessage): Promise<void> {
  if (!config.emailEnabled) {
    log.info({ subject, to: maskEmail(to) }, 'email not configured, skipping');
    if (config.nodeEnv === 'development') log.info({ text }, 'email body');
    metrics.emailSent.inc({ outcome: 'skipped' });
    return;
  }

  try {
    const res = await fetch(RESEND_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: config.emailFrom,
        to: [to],
        subject,
        html,
        text,
        ...(listUnsubscribeUrl
          ? {
              headers: {
                'List-Unsubscribe': `<${listUnsubscribeUrl}>`,
                'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
              },
            }
          : {}),
      }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      // Resend's error text can echo the recipient, so mask any address in it before logging
      const masked = detail.slice(0, 500).replace(/[^\s"'<>,]+@[^\s"'<>,]+/g, maskEmail);
      log.error({ subject, to: maskEmail(to), status: res.status, detail: masked }, 'Resend rejected email');
      metrics.emailSent.inc({ outcome: 'failed' });
      return;
    }
    metrics.emailSent.inc({ outcome: 'sent' });
  } catch (err) {
    log.error({ err, subject, to: maskEmail(to) }, 'failed to send email');
    metrics.emailSent.inc({ outcome: 'failed' });
  }
}
