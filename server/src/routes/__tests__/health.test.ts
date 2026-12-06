import express from 'express';
import request from 'supertest';
import { app } from '../../app';
import { createHealthRouter } from '../health';
import { createLogger } from '../../logger';
import { createRateLimiter } from '../../middleware/rateLimit';

jest.mock('../../db/pool', () => ({ pool: { query: jest.fn() } }));
jest.mock('../../auth/currentMember', () => ({ getCurrentMember: jest.fn() }));

import { pool } from '../../db/pool';

const mockQuery = pool.query as jest.Mock;

beforeEach(() => {
  mockQuery.mockReset();
});

describe('GET /api/health', () => {
  it('answers 200 { status: "ok" } without a session when the database answers', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ '?column?': 1 }] });
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
    expect(mockQuery).toHaveBeenCalledWith('SELECT 1');
  });

  it('answers 503 { status: "unavailable" } with no detail when the query rejects', async () => {
    mockQuery.mockRejectedValueOnce(new Error('connection refused at 10.0.0.5'));
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ status: 'unavailable' });
    expect(res.text).not.toContain('10.0.0.5');
  });

  it('keeps the plain /health for the Docker healthcheck, with no database call', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(mockQuery).not.toHaveBeenCalled();
  });
});

describe('createHealthRouter timeout', () => {
  function build(lines: Record<string, unknown>[]) {
    const a = express();
    const log = createLogger({
      level: 'trace',
      destination: { write: (s: string) => lines.push(JSON.parse(s)) },
    });
    a.use('/api/health', createHealthRouter({ timeoutMs: 50, log }));
    return a;
  }

  it('answers 503 when the query hangs past the timeout, and logs a warning', async () => {
    mockQuery.mockReturnValueOnce(new Promise(() => undefined)); // never settles
    const lines: Record<string, unknown>[] = [];
    const res = await request(build(lines)).get('/api/health');
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ status: 'unavailable' });
    expect(lines.find((l) => l.level === 'warn')?.msg).toBe('health check failed');
  });

  it('logs a warning when the query rejects', async () => {
    mockQuery.mockRejectedValueOnce(new Error('boom'));
    const lines: Record<string, unknown>[] = [];
    await request(build(lines)).get('/api/health');
    expect(lines.find((l) => l.level === 'warn')?.msg).toBe('health check failed');
  });
});

describe('createHealthRouter rate limit', () => {
  it('answers 429 over the limit without touching the database', async () => {
    mockQuery.mockResolvedValue({ rows: [{ '?column?': 1 }] });
    const a = express();
    a.use(
      '/api/health',
      createHealthRouter({
        limiter: createRateLimiter({ windowMs: 60_000, max: 2, enabledInTest: true }),
      }),
    );
    expect((await request(a).get('/api/health')).status).toBe(200);
    expect((await request(a).get('/api/health')).status).toBe(200);
    const res = await request(a).get('/api/health');
    expect(res.status).toBe(429);
    expect(mockQuery).toHaveBeenCalledTimes(2);
  });
});

describe('GET /metrics on the main app', () => {
  it('is not served: metrics live on their own port', async () => {
    expect((await request(app).get('/metrics')).status).toBe(404);
    expect((await request(app).get('/api/metrics')).status).toBe(404);
  });
});
