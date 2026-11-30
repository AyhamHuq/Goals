import request from 'supertest';

jest.mock('../db/pool', () => ({ pool: { query: jest.fn() } }));
jest.mock('../auth/currentMember', () => ({ getCurrentMember: jest.fn() }));

const ALLOW = 'access-control-allow-origin';

// config reads the environment when it is first imported, so set it before loading the app
let app: import('express').Express;
beforeAll(() => {
  process.env.BETTER_AUTH_URL = 'https://goals.example.com';
  process.env.TRUSTED_ORIGINS = 'https://staging.example.com';
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  app = require('../app').app;
});

describe('CORS allowlist', () => {
  it.each(['https://goals.example.com', 'https://staging.example.com'])(
    'allows credentialed requests from %s',
    async (origin) => {
      const res = await request(app).get('/health').set('Origin', origin);
      expect(res.status).toBe(200);
      expect(res.headers[ALLOW]).toBe(origin);
      expect(res.headers['access-control-allow-credentials']).toBe('true');
    },
  );

  it('does not grant CORS to an unlisted origin (no reflected origin)', async () => {
    const res = await request(app).get('/health').set('Origin', 'https://evil.example.com');
    expect(res.headers[ALLOW]).toBeUndefined();
    expect(res.headers['access-control-allow-credentials']).toBeUndefined();
  });

  it('answers the preflight for an unlisted origin without allow headers', async () => {
    const res = await request(app)
      .options('/api/goals')
      .set('Origin', 'https://evil.example.com')
      .set('Access-Control-Request-Method', 'POST');
    expect(res.headers[ALLOW]).toBeUndefined();
  });

  it('lets requests without an Origin header through (same-origin, curl, health checks)', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
  });

  it('does not allow the Vite dev origin outside development', async () => {
    const res = await request(app).get('/health').set('Origin', 'http://localhost:5173');
    expect(res.headers[ALLOW]).toBeUndefined();
  });
});
