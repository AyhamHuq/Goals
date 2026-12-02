export {};

const ENV_KEYS = [
  'RESEND_API_KEY',
  'EMAIL_FROM',
  'NODE_ENV',
  'BETTER_AUTH_SECRET',
  'BETTER_AUTH_URL',
] as const;
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  ENV_KEYS.forEach((k) => {
    saved[k] = process.env[k];
    delete process.env[k];
  });
  process.env.NODE_ENV = 'test';
  jest.resetModules();
});
afterEach(() => {
  ENV_KEYS.forEach((k) => {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  });
});

/** Loads auth.ts with better-auth and emailService mocked and returns what it handed to betterAuth(). */
async function buildOptions() {
  const sendEmail = jest.fn().mockResolvedValue(undefined);
  const betterAuth = jest.fn((opts: unknown) => ({ opts }));
  jest.doMock('../../db/pool', () => ({ pool: { query: jest.fn() } }));
  jest.doMock('../../services/emailService', () => ({ sendEmail }));
  jest.doMock('better-auth', () => ({ betterAuth }));
  const { getAuth } = jest.requireActual('../auth') as typeof import('../auth');
  await getAuth();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const opts = betterAuth.mock.calls[0][0] as any;
  return { opts, sendEmail };
}

const user = { id: 'u1', email: 'a@example.com', name: 'Alice' };

describe('auth email wiring', () => {
  it('sends the reset-password email through emailService', async () => {
    const { opts, sendEmail } = await buildOptions();
    await opts.emailAndPassword.sendResetPassword({
      user,
      url: 'https://goals.example.com/api/auth/reset-password/tok?callbackURL=%2Freset-password',
      token: 'tok',
    });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const sent = sendEmail.mock.calls[0][0];
    expect(sent.to).toBe('a@example.com');
    expect(sent.subject).toBe('Reset your password');
    expect(sent.text).toContain('/api/auth/reset-password/tok');
    expect(sent.html).toContain('/api/auth/reset-password/tok');
  });

  it('does not wait for the email to be sent (so timing cannot reveal whether an account exists)', async () => {
    const { opts, sendEmail } = await buildOptions();
    // A send that never finishes: the callbacks must still return
    sendEmail.mockReturnValue(new Promise<void>(() => undefined));
    const never = Symbol('timed out');
    const timeout = () => new Promise((resolve) => setTimeout(() => resolve(never), 50));

    const reset = opts.emailAndPassword.sendResetPassword({ user, url: 'https://x.test/r', token: 't' });
    await expect(Promise.race([reset, timeout()])).resolves.not.toBe(never);
    expect(sendEmail).toHaveBeenCalledTimes(1);

    const verify = opts.emailVerification.sendVerificationEmail({ user, url: 'https://x.test/v', token: 't' });
    await expect(Promise.race([verify, timeout()])).resolves.not.toBe(never);
    expect(sendEmail).toHaveBeenCalledTimes(2);
  });

  it('expires reset tokens after about an hour', async () => {
    const { opts } = await buildOptions();
    expect(opts.emailAndPassword.resetPasswordTokenExpiresIn).toBe(3600);
  });

  it('never requires email verification to sign in', async () => {
    const { opts } = await buildOptions();
    expect(opts.emailAndPassword.requireEmailVerification).toBe(false);
  });

  it('does not send a verification email on sign-up when email is not configured', async () => {
    const { opts } = await buildOptions();
    expect(opts.emailVerification.sendOnSignUp).toBe(false);
  });

  it('sends a verification email on sign-up when email is configured', async () => {
    process.env.RESEND_API_KEY = 're_123';
    process.env.EMAIL_FROM = 'Family Goals <noreply@ayhamhuq.com>';
    const { opts, sendEmail } = await buildOptions();
    expect(opts.emailVerification.sendOnSignUp).toBe(true);
    await opts.emailVerification.sendVerificationEmail({
      user,
      url: 'https://goals.example.com/api/auth/verify-email?token=t&callbackURL=%2F',
      token: 't',
    });
    const sent = sendEmail.mock.calls[0][0];
    expect(sent.to).toBe('a@example.com');
    expect(sent.subject).toBe('Verify your email');
  });
});

describe('auth rate limiting', () => {
  // Better Auth only turns its limiter on for NODE_ENV=production by default, so staging
  // would have none unless it is enabled explicitly.
  it.each(['production', 'staging'])('is enabled in %s', async (env) => {
    process.env.NODE_ENV = env;
    process.env.BETTER_AUTH_SECRET = 'a-real-secret';
    process.env.BETTER_AUTH_URL = 'https://goals.example.com';
    const { opts } = await buildOptions();
    expect(opts.rateLimit.enabled).toBe(true);
  });

  it.each(['development', 'test'])('is left off in %s', async (env) => {
    process.env.NODE_ENV = env;
    const { opts } = await buildOptions();
    expect(opts.rateLimit.enabled).toBe(false);
  });
});
