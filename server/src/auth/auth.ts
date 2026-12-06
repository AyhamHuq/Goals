import { pool } from '../db/pool';
import { assertAuthConfig, config, getAllowedOrigins } from '../config';
import { sendEmail } from '../services/emailService';
import { logger } from '../logger';
import { resetPasswordEmail, verifyEmailEmail } from '../services/emailTemplates';

const SESSION_LIFETIME_SECONDS = 60 * 60 * 24 * 60; // ~60 days: PWA users rarely re-login
const RESET_TOKEN_LIFETIME_SECONDS = 60 * 60; // password reset links work for one hour

// Caddy and nginx sit in front of Express on private Docker addresses. Their hops are
// skipped when walking X-Forwarded-For so Better Auth rate-limits the real client IP.
const PRIVATE_PROXY_RANGES = ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '127.0.0.1', '::1'];

// better-auth ships ESM only, while this server compiles to CommonJS. A dynamic import()
// (preserved by `module: node16`) loads it on every supported Node version, so it is
// created lazily on first use rather than at import time.
const authLog = logger.child({ module: 'auth' });

async function createAuth() {
  assertAuthConfig();
  const { betterAuth } = await import('better-auth');

  const googleEnabled = Boolean(config.googleClientId && config.googleClientSecret);

  return betterAuth({
    appName: 'Family Goals',
    database: pool,
    secret: config.betterAuthSecret || undefined,
    baseURL: config.betterAuthUrl || undefined,
    trustedOrigins: getAllowedOrigins(),
    // Better Auth would print its own text lines; send them through our JSON logger instead.
    // Only Error arguments are kept (as err): other arguments can hold emails or tokens.
    logger: {
      log: (level, message, ...args) => {
        const err = args.find((arg): arg is Error => arg instanceof Error);
        authLog[level](err ? { err } : {}, message);
      },
    },
    // Postgres reserves "user", and "users" is our own profile table.
    user: { modelName: 'auth_user' },
    session: { modelName: 'auth_session', expiresIn: SESSION_LIFETIME_SECONDS },
    account: { modelName: 'auth_account' },
    verification: { modelName: 'auth_verification' },
    emailAndPassword: {
      enabled: true,
      // Email is optional, so a login never depends on a verified address.
      requireEmailVerification: false,
      resetPasswordTokenExpiresIn: RESET_TOKEN_LIFETIME_SECONDS,
      // The client asks with redirectTo "/reset-password"; the emailed link goes through
      // <BETTER_AUTH_URL>/api/auth/reset-password/<token> and lands there with ?token=...
      // (or ?error=INVALID_TOKEN). Without email configured sendEmail only logs, and the
      // client does not offer "forgot password" at all (see GET /api/auth-config).
      // Fire and forget: Better Auth only calls this when the account exists, so waiting for
      // the Resend round trip would make "account exists" measurably slower and leak it.
      // sendEmail never throws.
      sendResetPassword: async ({ user, url }) => {
        void sendEmail({ to: user.email, ...resetPasswordEmail(url) });
      },
    },
    emailVerification: {
      sendOnSignUp: config.emailEnabled,
      sendVerificationEmail: async ({ user, url }) => {
        void sendEmail({ to: user.email, ...verifyEmailEmail(url) });
      },
    },
    socialProviders: googleEnabled
      ? { google: { clientId: config.googleClientId, clientSecret: config.googleClientSecret } }
      : {},
    // Better Auth's own default is on only for NODE_ENV=production, which would leave staging
    // (NODE_ENV=staging) with no limiter on sign-in and password reset. On everywhere but
    // local development and tests.
    rateLimit: { enabled: config.nodeEnv !== 'development' && config.nodeEnv !== 'test' },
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
