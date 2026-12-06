import request from 'supertest';
import { app } from '../app';

jest.mock('../db/pool', () => ({ pool: { query: jest.fn() } }));
jest.mock('../auth/currentMember', () => ({ getCurrentMember: jest.fn() }));
jest.mock('../auth/auth', () => ({ getAuth: jest.fn() }));

import { pool } from '../db/pool';
import { getAuth } from '../auth/auth';
import { mockMember, mockSignedOut } from '../test/auth';

const mockQuery = pool.query as jest.Mock;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

beforeEach(() => {
  mockQuery.mockReset();
  mockMember();
});

describe('X-Request-Id on the real app', () => {
  it('generates a UUID when the request has none', async () => {
    const res = await request(app).get('/health');
    expect(res.headers['x-request-id']).toMatch(UUID);
  });

  it('generates a different one per request', async () => {
    const a = await request(app).get('/health');
    const b = await request(app).get('/health');
    expect(a.headers['x-request-id']).not.toBe(b.headers['x-request-id']);
  });

  it('propagates a sane id from nginx', async () => {
    const res = await request(app)
      .get('/health')
      .set('X-Request-Id', '0123456789abcdef0123456789abcdef');
    expect(res.headers['x-request-id']).toBe('0123456789abcdef0123456789abcdef');
  });

  it('replaces an invalid id', async () => {
    const res = await request(app).get('/health').set('X-Request-Id', 'bad id with spaces');
    expect(res.headers['x-request-id']).toMatch(UUID);
  });

  it('is on 401 responses', async () => {
    mockSignedOut();
    const res = await request(app).get('/api/users');
    expect(res.status).toBe(401);
    expect(res.headers['x-request-id']).toMatch(UUID);
  });

  it('is set before Better Auth runs, so /api/auth/* requests carry it too', async () => {
    (getAuth as jest.Mock).mockRejectedValue(new Error('auth unavailable'));
    const res = await request(app).get('/api/auth/get-session').set('X-Request-Id', 'auth-call-1');
    expect(res.status).toBe(500);
    expect(res.headers['x-request-id']).toBe('auth-call-1');
    expect(res.body).toEqual({ error: 'Internal server error', requestId: 'auth-call-1' });
  });

  it('puts the same id in the header and the body of a 5xx response', async () => {
    mockQuery.mockRejectedValueOnce(new Error('connection refused'));
    const res = await request(app).get('/api/users').set('X-Request-Id', 'trace-me-42');
    expect(res.status).toBe(500);
    expect(res.headers['x-request-id']).toBe('trace-me-42');
    expect(res.body).toEqual({ error: 'Internal server error', requestId: 'trace-me-42' });
  });

  it('does not leak the request id into 4xx bodies', async () => {
    const res = await request(app)
      .post('/api/push/subscribe')
      .send({ subscription: { endpoint: 'x' } });
    expect(res.status).toBe(400);
    expect(res.body).not.toHaveProperty('requestId');
  });
});
