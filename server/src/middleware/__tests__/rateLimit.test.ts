import express from 'express';
import request from 'supertest';
import { createRateLimiter, rateLimitKey } from '../rateLimit';
import { config } from '../../config';

/** A tiny app where the caller picks its identity with headers (stand-in for requireMember/requireSession). */
function buildApp(max: number) {
  const app = express();
  app.set('trust proxy', 'loopback, linklocal, uniquelocal');
  app.use((req, _res, next) => {
    const member = req.header('x-member');
    const authUser = req.header('x-auth-user');
    if (member) req.member = { id: member, group_id: 'g', role: 'member' };
    if (authUser) req.authUser = { id: authUser, email: 'a@example.com', name: 'A' };
    next();
  });
  app.post('/limited', createRateLimiter({ windowMs: 60_000, max, enabledInTest: true }), (_req, res) => {
    res.json({ ok: true });
  });
  return app;
}

describe('createRateLimiter', () => {
  it('answers 429 { error } for the same member past the limit, but not another member', async () => {
    const app = buildApp(2);
    const as = (id: string) => request(app).post('/limited').set('x-member', id);

    expect((await as('m1')).status).toBe(200);
    expect((await as('m1')).status).toBe(200);
    const blocked = await as('m1');
    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({ error: 'Too many requests, please try again later' });

    expect((await as('m2')).status).toBe(200);
  });

  it('sends draft-7 rate limit headers and no legacy X-RateLimit headers', async () => {
    const app = buildApp(5);
    const res = await request(app).post('/limited').set('x-member', 'm1');
    expect(res.headers['ratelimit']).toBeDefined();
    expect(res.headers['ratelimit-policy']).toBeDefined();
    expect(res.headers['x-ratelimit-limit']).toBeUndefined();
  });

  it('keys session-only routes by the auth user id', async () => {
    const app = buildApp(1);
    const as = (id: string) => request(app).post('/limited').set('x-auth-user', id);

    expect((await as('a1')).status).toBe(200);
    expect((await as('a1')).status).toBe(429);
    expect((await as('a2')).status).toBe(200);
  });

  it('does not let people behind the same IP share a budget when they are signed in', async () => {
    const app = buildApp(1);
    // Same client IP (and the same Cloudflare-style forwarded address), different identities
    const as = (id: string) =>
      request(app).post('/limited').set('x-member', id).set('X-Forwarded-For', '203.0.113.9');
    expect((await as('m1')).status).toBe(200);
    expect((await as('m2')).status).toBe(200);
    expect((await as('m1')).status).toBe(429);
  });

  it('falls back to the client IP when there is no identity', async () => {
    const app = buildApp(1);
    const from = (ip: string) => request(app).post('/limited').set('X-Forwarded-For', ip);
    expect((await from('198.51.100.1')).status).toBe(200);
    expect((await from('198.51.100.1')).status).toBe(429);
    expect((await from('198.51.100.2')).status).toBe(200);
  });

  it('is skipped under NODE_ENV=test unless enabledInTest is set', async () => {
    expect(config.nodeEnv).toBe('test');
    const app = express();
    app.post('/open', createRateLimiter({ windowMs: 60_000, max: 1 }), (_req, res) => {
      res.json({ ok: true });
    });
    expect((await request(app).post('/open')).status).toBe(200);
    expect((await request(app).post('/open')).status).toBe(200);
  });
});

describe('rateLimitKey', () => {
  it('prefers the member id, then the auth user id, then the IP', () => {
    const base = { ip: '203.0.113.9' };
    expect(
      rateLimitKey({ ...base, member: { id: 'm1' }, authUser: { id: 'a1' } } as never),
    ).toBe('member:m1');
    expect(rateLimitKey({ ...base, authUser: { id: 'a1' } } as never)).toBe('user:a1');
    expect(rateLimitKey(base as never)).toBe('ip:203.0.113.9');
  });
});
