// Fail safe: an unset NODE_ENV means production, never development. Development switches on demo
// logins with a publicly known password, relaxes the secret check and adds localhost CORS, so
// it has to be asked for explicitly (dev.sh and .env.example set NODE_ENV=development).
const nodeEnv = process.env.NODE_ENV || 'production';

const splitList = (value: string | undefined): string[] =>
  (value ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

export const config = {
  port: Number(process.env.PORT) || 3001,
  databaseUrl: process.env.DATABASE_URL || 'postgres://goals:goals@localhost:5432/goals',
  nodeEnv,
  // trace, debug, info, warn, error, fatal or silent. Tests stay quiet unless LOG_LEVEL is set.
  logLevel: process.env.LOG_LEVEL || (nodeEnv === 'test' ? 'silent' : 'info'),
  // Port of the separate Prometheus /metrics server (never the app port). 0 or empty turns it off.
  metricsPort:
    process.env.METRICS_PORT === undefined ? 9464 : Number(process.env.METRICS_PORT) || 0,
  // Shown as goals_app_info{version}: the git sha when CI passes one (APP_VERSION). Empty = unknown.
  appVersion: process.env.APP_VERSION || '',
  // The group's wall clock: reminders fire in it and "today" means this timezone's date
  timezone: process.env.APP_TIMEZONE || process.env.TZ || 'America/New_York',
  sandbox: process.env.SANDBOX === 'true',
  vapidPublicKey: process.env.VAPID_PUBLIC_KEY || '',
  vapidPrivateKey: process.env.VAPID_PRIVATE_KEY || '',
  vapidEmail: process.env.VAPID_EMAIL || 'mailto:admin@example.com',
  adminUserId: process.env.ADMIN_USER_ID || '',
  // Password of the read-only `grafana_ro` Postgres login behind Grafana's Product usage
  // dashboard. Unset = the login is not created or touched.
  reportingDbPassword: process.env.REPORTING_DB_PASSWORD || '',
  betterAuthSecret: process.env.BETTER_AUTH_SECRET || '',
  // Public origin of the app, e.g. https://goals.ayhamhuq.com. In development the Vite dev
  // server (which proxies /api to Express) is the origin the browser sees.
  betterAuthUrl:
    process.env.BETTER_AUTH_URL || (nodeEnv === 'development' ? 'http://localhost:5173' : ''),
  trustedOrigins: splitList(process.env.TRUSTED_ORIGINS),
  googleClientId: process.env.GOOGLE_CLIENT_ID || '',
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
  // One-tap demo sign-in ("Try as..."). Only for throwaway data: the sandbox and local
  // development. Never on for production or staging on its own.
  quickLogin: process.env.SANDBOX === 'true' || nodeEnv === 'development',
  demoPassword: process.env.DEMO_PASSWORD || 'demo-password',
  // Optional email (Resend): forgot-password and email verification. Off unless both are set.
  resendApiKey: process.env.RESEND_API_KEY || '',
  emailFrom: process.env.EMAIL_FROM || '',
  emailEnabled: Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM),
};

/** Browser origins allowed to call the API cross-origin (CORS) and to submit auth requests. */
export function getAllowedOrigins(): string[] {
  const origins = [config.betterAuthUrl, ...config.trustedOrigins];
  if (config.nodeEnv === 'development') origins.push('http://localhost:5173');
  return [...new Set(origins.filter(Boolean))];
}

/**
 * Every environment except local development and tests must set a real auth secret and the
 * public URL. Without BETTER_AUTH_URL, Better Auth builds password-reset and verification links
 * from the request's Host header, which lets an attacker poison them.
 */
export function assertAuthConfig(): void {
  const lax = config.nodeEnv === 'development' || config.nodeEnv === 'test';
  if (lax) return;
  if (!config.betterAuthSecret) {
    throw new Error(
      'BETTER_AUTH_SECRET is required when NODE_ENV is "' +
        config.nodeEnv +
        '". Generate one with: openssl rand -base64 32',
    );
  }
  if (!config.betterAuthUrl) {
    throw new Error(
      'BETTER_AUTH_URL is required when NODE_ENV is "' +
        config.nodeEnv +
        '" (the public origin, e.g. https://goals.example.com).',
    );
  }
}
