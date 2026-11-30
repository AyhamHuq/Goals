import { pool } from '../db/pool';
import { assertAuthConfig, config } from '../config';

const SESSION_LIFETIME_SECONDS = 60 * 60 * 24 * 60; // ~60 days: PWA users rarely re-login

// Caddy and nginx sit in front of Express on private Docker addresses. Their hops are
// skipped when walking X-Forwarded-For so Better Auth rate-limits the real client IP.
const PRIVATE_PROXY_RANGES = ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '127.0.0.1', '::1'];

export function getTrustedOrigins(): string[] {
  const origins = [config.betterAuthUrl, ...config.trustedOrigins];
  if (config.nodeEnv === 'development') origins.push('http://localhost:5173');
  return [...new Set(origins.filter(Boolean))];
}

// better-auth ships ESM only, while this server compiles to CommonJS. A dynamic import()
// (preserved by `module: node16`) loads it on every supported Node version, so it is
// created lazily on first use rather than at import time.
async function createAuth() {
  assertAuthConfig();
  const { betterAuth } = await import('better-auth');

  const googleEnabled = Boolean(config.googleClientId && config.googleClientSecret);

  return betterAuth({
    appName: 'Family Goals',
    database: pool,
    secret: config.betterAuthSecret || undefined,
    baseURL: config.betterAuthUrl || undefined,
    trustedOrigins: getTrustedOrigins(),
    // Postgres reserves "user", and "users" is our own profile table.
    user: { modelName: 'auth_user' },
    session: { modelName: 'auth_session', expiresIn: SESSION_LIFETIME_SECONDS },
    account: { modelName: 'auth_account' },
    verification: { modelName: 'auth_verification' },
    emailAndPassword: { enabled: true },
    socialProviders: googleEnabled
      ? { google: { clientId: config.googleClientId, clientSecret: config.googleClientSecret } }
      : {},
    advanced: {
      ipAddress: {
        ipAddressHeaders: ['x-forwarded-for'],
        trustedProxies: PRIVATE_PROXY_RANGES,
      },
    },
  });
}

export type Auth = Awaited<ReturnType<typeof createAuth>>;

let authPromise: Promise<Auth> | undefined;

export function getAuth(): Promise<Auth> {
  if (!authPromise) {
    authPromise = createAuth().catch((err) => {
      authPromise = undefined; // allow a retry instead of caching the failure
      throw err;
    });
  }
  return authPromise;
}
