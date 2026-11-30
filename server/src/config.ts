const nodeEnv = process.env.NODE_ENV || 'development';

const splitList = (value: string | undefined): string[] =>
  (value ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

export const config = {
  port: Number(process.env.PORT) || 3001,
  databaseUrl: process.env.DATABASE_URL || 'postgres://goals:goals@localhost:5432/goals',
  nodeEnv,
  sandbox: process.env.SANDBOX === 'true',
  vapidPublicKey: process.env.VAPID_PUBLIC_KEY || '',
  vapidPrivateKey: process.env.VAPID_PRIVATE_KEY || '',
  vapidEmail: process.env.VAPID_EMAIL || 'mailto:admin@example.com',
  adminPin: process.env.ADMIN_PIN || '',
  adminUserId: process.env.ADMIN_USER_ID || '',
  betterAuthSecret: process.env.BETTER_AUTH_SECRET || '',
  // Public origin of the app, e.g. https://goals.ayhamhuq.com. In development the Vite dev
  // server (which proxies /api to Express) is the origin the browser sees.
  betterAuthUrl:
    process.env.BETTER_AUTH_URL || (nodeEnv === 'development' ? 'http://localhost:5173' : ''),
  trustedOrigins: splitList(process.env.TRUSTED_ORIGINS),
  googleClientId: process.env.GOOGLE_CLIENT_ID || '',
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
};

/** Every environment except local development and tests must set a real auth secret. */
export function assertAuthConfig(): void {
  const lax = config.nodeEnv === 'development' || config.nodeEnv === 'test';
  if (!lax && !config.betterAuthSecret) {
    throw new Error(
      'BETTER_AUTH_SECRET is required when NODE_ENV is "' +
        config.nodeEnv +
        '". Generate one with: openssl rand -base64 32',
    );
  }
}
