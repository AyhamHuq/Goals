// Simple branded transactional emails. Table-free, inline-styled HTML works in every client;
// the plain-text part is the fallback (and what shows in development logs).
// Colors mirror client/src/theme/tokens.ts (primary #6C5CE7, text #1A1A2E).

const APP_NAME = 'Family Goals';
const PRIMARY = '#6C5CE7';
const TEXT = '#1A1A2E';
const MUTED = '#6B7280';

export interface EmailContent {
  subject: string;
  html: string;
  text: string;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function layout(heading: string, intro: string, buttonLabel: string, url: string, footer: string): string {
  const href = escapeHtml(url);
  return `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#F4F3FF;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:${TEXT};">
    <div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:16px;padding:32px;">
      <p style="margin:0 0 16px;font-size:14px;font-weight:700;color:${PRIMARY};letter-spacing:0.02em;">${APP_NAME}</p>
      <h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;">${escapeHtml(heading)}</h1>
      <p style="margin:0 0 24px;font-size:16px;line-height:1.5;">${escapeHtml(intro)}</p>
      <p style="margin:0 0 24px;">
        <a href="${href}" style="display:inline-block;background:${PRIMARY};color:#ffffff;text-decoration:none;font-weight:700;font-size:16px;padding:14px 28px;border-radius:12px;">${escapeHtml(buttonLabel)}</a>
      </p>
      <p style="margin:0 0 8px;font-size:13px;line-height:1.5;color:${MUTED};">Button not working? Copy and paste this link into your browser:</p>
      <p style="margin:0 0 24px;font-size:13px;line-height:1.5;word-break:break-all;"><a href="${href}" style="color:${PRIMARY};">${href}</a></p>
      <p style="margin:0;font-size:13px;line-height:1.5;color:${MUTED};">${escapeHtml(footer)}</p>
    </div>
  </body>
</html>`;
}

export function resetPasswordEmail(url: string): EmailContent {
  const intro = `Someone asked to reset the password for your ${APP_NAME} account. This link works for one hour.`;
  const footer = "If you didn't ask for this, you can ignore this email. Your password won't change.";
  return {
    subject: 'Reset your password',
    html: layout('Reset your password', intro, 'Choose a new password', url, footer),
    text: `${intro}\n\nChoose a new password: ${url}\n\n${footer}\n\n- ${APP_NAME}`,
  };
}

export function verifyEmailEmail(url: string): EmailContent {
  const intro = `Confirm this email address for your ${APP_NAME} account so we can reach you if you ever need to reset your password.`;
  const footer = "If you didn't create an account, you can ignore this email.";
  return {
    subject: 'Verify your email',
    html: layout('Verify your email', intro, 'Verify email', url, footer),
    text: `${intro}\n\nVerify your email: ${url}\n\n${footer}\n\n- ${APP_NAME}`,
  };
}
