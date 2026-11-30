export {};

const ENV_KEYS = ['NODE_ENV', 'BETTER_AUTH_SECRET', 'BETTER_AUTH_URL', 'TRUSTED_ORIGINS'] as const;
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  ENV_KEYS.forEach((k) => {
    saved[k] = process.env[k];
    delete process.env[k];
  });
  jest.resetModules();
});
afterEach(() => {
  ENV_KEYS.forEach((k) => {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  });
});

function loadConfig() {
  return jest.requireActual('../config') as typeof import('../config');
}

describe('assertAuthConfig', () => {
  it('allows a missing secret in development', () => {
    process.env.NODE_ENV = 'development';
    expect(() => loadConfig().assertAuthConfig()).not.toThrow();
  });

  it('allows a missing secret in test', () => {
    process.env.NODE_ENV = 'test';
    expect(() => loadConfig().assertAuthConfig()).not.toThrow();
  });

  it.each(['production', 'staging'])('throws a clear error without a secret in %s', (env) => {
    process.env.NODE_ENV = env;
    expect(() => loadConfig().assertAuthConfig()).toThrow(/BETTER_AUTH_SECRET is required/);
  });

  it('passes in production when the secret is set', () => {
    process.env.NODE_ENV = 'production';
    process.env.BETTER_AUTH_SECRET = 'a-real-secret';
    expect(() => loadConfig().assertAuthConfig()).not.toThrow();
  });
});

describe('config auth settings', () => {
  it('parses TRUSTED_ORIGINS as a trimmed comma-separated list', () => {
    process.env.TRUSTED_ORIGINS = ' https://a.example.com, https://b.example.com ,,';
    expect(loadConfig().config.trustedOrigins).toEqual([
      'https://a.example.com',
      'https://b.example.com',
    ]);
  });

  it('defaults BETTER_AUTH_URL to the Vite dev server only in development', () => {
    process.env.NODE_ENV = 'development';
    expect(loadConfig().config.betterAuthUrl).toBe('http://localhost:5173');
    jest.resetModules();
    process.env.NODE_ENV = 'production';
    expect(loadConfig().config.betterAuthUrl).toBe('');
  });
});
