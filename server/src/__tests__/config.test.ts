export {};

const ENV_KEYS = [
  'NODE_ENV',
  'BETTER_AUTH_SECRET',
  'BETTER_AUTH_URL',
  'TRUSTED_ORIGINS',
  'DEMO_SEED',
  'SANDBOX',
  'DEMO_PASSWORD',
] as const;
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

describe('config.quickLogin', () => {
  it.each(['production', 'staging', 'test'])('is off in %s by default', (env) => {
    process.env.NODE_ENV = env;
    expect(loadConfig().config.quickLogin).toBe(false);
  });

  it('is off when the flags are anything but "true"', () => {
    process.env.NODE_ENV = 'production';
    process.env.DEMO_SEED = 'false';
    process.env.SANDBOX = '1';
    expect(loadConfig().config.quickLogin).toBe(false);
  });

  it('is on in development', () => {
    process.env.NODE_ENV = 'development';
    expect(loadConfig().config.quickLogin).toBe(true);
  });

  it('is on for the public demo (DEMO_SEED=true), even though it runs as production', () => {
    process.env.NODE_ENV = 'production';
    process.env.DEMO_SEED = 'true';
    expect(loadConfig().config.quickLogin).toBe(true);
  });

  it('is on for the sandbox (SANDBOX=true)', () => {
    process.env.NODE_ENV = 'production';
    process.env.SANDBOX = 'true';
    expect(loadConfig().config.quickLogin).toBe(true);
  });

  it('defaults the demo password and lets DEMO_PASSWORD override it', () => {
    expect(loadConfig().config.demoPassword).toBe('demo-password');
    jest.resetModules();
    process.env.DEMO_PASSWORD = 'something-else';
    expect(loadConfig().config.demoPassword).toBe('something-else');
  });
});

describe('getAllowedOrigins', () => {
  it('combines BETTER_AUTH_URL and TRUSTED_ORIGINS without duplicates', () => {
    process.env.NODE_ENV = 'production';
    process.env.BETTER_AUTH_URL = 'https://goals.example.com';
    process.env.TRUSTED_ORIGINS = 'https://goals.example.com,https://staging.example.com';
    expect(loadConfig().getAllowedOrigins()).toEqual([
      'https://goals.example.com',
      'https://staging.example.com',
    ]);
  });

  it('adds the Vite dev server only in development', () => {
    process.env.NODE_ENV = 'development';
    process.env.BETTER_AUTH_URL = 'http://localhost:8080';
    expect(loadConfig().getAllowedOrigins()).toEqual([
      'http://localhost:8080',
      'http://localhost:5173',
    ]);
    jest.resetModules();
    process.env.NODE_ENV = 'production';
    expect(loadConfig().getAllowedOrigins()).toEqual(['http://localhost:8080']);
  });

  it('is empty when nothing is configured in production', () => {
    process.env.NODE_ENV = 'production';
    expect(loadConfig().getAllowedOrigins()).toEqual([]);
  });
});
