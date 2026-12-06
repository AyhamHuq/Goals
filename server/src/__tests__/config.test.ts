export {};

const ENV_KEYS = [
  'NODE_ENV',
  'BETTER_AUTH_SECRET',
  'BETTER_AUTH_URL',
  'TRUSTED_ORIGINS',
  'SANDBOX',
  'DEMO_PASSWORD',
  'RESEND_API_KEY',
  'EMAIL_FROM',
  'METRICS_PORT',
  'APP_VERSION',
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
    process.env.BETTER_AUTH_URL = 'https://goals.example.com';
    expect(() => loadConfig().assertAuthConfig()).toThrow(/BETTER_AUTH_SECRET is required/);
  });

  it('passes in production when the secret and public URL are set', () => {
    process.env.NODE_ENV = 'production';
    process.env.BETTER_AUTH_SECRET = 'a-real-secret';
    process.env.BETTER_AUTH_URL = 'https://goals.example.com';
    expect(() => loadConfig().assertAuthConfig()).not.toThrow();
  });

  it.each(['production', 'staging'])(
    'throws without BETTER_AUTH_URL in %s (links would be built from the Host header)',
    (env) => {
      process.env.NODE_ENV = env;
      process.env.BETTER_AUTH_SECRET = 'a-real-secret';
      expect(() => loadConfig().assertAuthConfig()).toThrow(/BETTER_AUTH_URL is required/);
    },
  );

  it.each(['development', 'test'])('does not require BETTER_AUTH_URL in %s', (env) => {
    process.env.NODE_ENV = env;
    expect(() => loadConfig().assertAuthConfig()).not.toThrow();
  });
});

describe('config.nodeEnv', () => {
  it('fails safe to production when NODE_ENV is unset', () => {
    expect(loadConfig().config.nodeEnv).toBe('production');
  });

  it('keeps demo logins and the dev origin off when NODE_ENV is unset', () => {
    const { config, getAllowedOrigins } = loadConfig();
    expect(config.quickLogin).toBe(false);
    expect(config.betterAuthUrl).toBe('');
    expect(getAllowedOrigins()).toEqual([]);
  });

  it('requires a secret when NODE_ENV is unset', () => {
    expect(() => loadConfig().assertAuthConfig()).toThrow(/BETTER_AUTH_SECRET is required/);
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

  it('is off when SANDBOX is anything but "true"', () => {
    process.env.NODE_ENV = 'production';
    process.env.SANDBOX = '1';
    expect(loadConfig().config.quickLogin).toBe(false);
  });

  it('is on in development', () => {
    process.env.NODE_ENV = 'development';
    expect(loadConfig().config.quickLogin).toBe(true);
  });

  it('ignores DEMO_SEED: the public demo is gone', () => {
    process.env.NODE_ENV = 'production';
    process.env.DEMO_SEED = 'true';
    expect(loadConfig().config.quickLogin).toBe(false);
    delete process.env.DEMO_SEED;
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

describe('config.emailEnabled', () => {
  it('is off by default', () => {
    expect(loadConfig().config.emailEnabled).toBe(false);
  });

  it('needs both RESEND_API_KEY and EMAIL_FROM', () => {
    process.env.RESEND_API_KEY = 're_123';
    expect(loadConfig().config.emailEnabled).toBe(false);
    jest.resetModules();
    process.env.EMAIL_FROM = 'Family Goals <noreply@ayhamhuq.com>';
    expect(loadConfig().config.emailEnabled).toBe(true);
    expect(loadConfig().config.emailFrom).toBe('Family Goals <noreply@ayhamhuq.com>');
  });
});

describe('config.metricsPort', () => {
  it('defaults to 9464', () => {
    expect(loadConfig().config.metricsPort).toBe(9464);
  });

  it('reads METRICS_PORT', () => {
    process.env.METRICS_PORT = '9999';
    expect(loadConfig().config.metricsPort).toBe(9999);
  });

  it.each(['0', '', 'not-a-number'])('is 0 (metrics server off) for METRICS_PORT=%j', (value) => {
    process.env.METRICS_PORT = value;
    expect(loadConfig().config.metricsPort).toBe(0);
  });
});

describe('config.appVersion', () => {
  it('is empty when APP_VERSION is unset or blank', () => {
    expect(loadConfig().config.appVersion).toBe('');
    process.env.APP_VERSION = '';
    jest.resetModules();
    expect(loadConfig().config.appVersion).toBe('');
  });

  it('reads APP_VERSION', () => {
    process.env.APP_VERSION = 'abc1234';
    expect(loadConfig().config.appVersion).toBe('abc1234');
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
