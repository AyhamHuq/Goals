import request from 'supertest';
import { app } from '../../app';

jest.mock('../../db/pool', () => ({
  pool: { query: jest.fn() },
}));
jest.mock('../../auth/currentMember', () => ({ getCurrentMember: jest.fn() }));

import { pool } from '../../db/pool';
import { config } from '../../config';
import { mockMember, ME_ID, TEAMMATE_ID } from '../../test/auth';

const mockQuery = pool.query as jest.Mock;

const FOREIGN_USER_ID = '999e4567-e89b-12d3-a456-426614174000';
const subscription = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
  keys: { p256dh: 'p256', auth: 'authkey' },
};

beforeEach(() => {
  mockQuery.mockReset();
  mockMember();
});

describe('POST /api/push/subscribe', () => {
  it('stores the subscription for me', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const res = await request(app).post('/api/push/subscribe').send({ subscription });
    expect(res.status).toBe(201);
    expect(mockQuery.mock.calls[0][1]).toEqual([ME_ID, subscription.endpoint, 'p256', 'authkey']);
  });

  it('ignores a userId in the body (cannot subscribe on behalf of someone else)', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const res = await request(app)
      .post('/api/push/subscribe')
      .send({ userId: FOREIGN_USER_ID, subscription });
    expect(res.status).toBe(201);
    expect(mockQuery.mock.calls[0][1][0]).toBe(ME_ID);
  });

  it('returns 400 for a malformed subscription', async () => {
    const res = await request(app)
      .post('/api/push/subscribe')
      .send({ subscription: { endpoint: 'not a url' } });
    expect(res.status).toBe(400);
  });

  it.each([
    'http://fcm.googleapis.com/fcm/send/abc',
    'https://push.example.com/abc',
    'https://evilfcm.googleapis.com.attacker.com/x',
    'https://169.254.169.254/latest/meta-data',
    'https://localhost:3001/api/users',
  ])('rejects the endpoint %s (not a known push service over https)', async (endpoint) => {
    const res = await request(app)
      .post('/api/push/subscribe')
      .send({ subscription: { ...subscription, endpoint } });
    expect(res.status).toBe(400);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it.each([
    'https://updates.push.services.mozilla.com/wpush/v2/abc',
    'https://web.push.apple.com/abc',
    'https://wns2-par02p.notify.windows.com/w/?token=abc',
    'https://android.googleapis.com/gcm/send/abc',
  ])('accepts the endpoint %s', async (endpoint) => {
    mockQuery.mockResolvedValue({ rows: [] });
    const res = await request(app)
      .post('/api/push/subscribe')
      .send({ subscription: { ...subscription, endpoint } });
    expect(res.status).toBe(201);
  });

  it('refreshes created_at when the same endpoint is re-subscribed (so it counts as newest)', async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    await request(app).post('/api/push/subscribe').send({ subscription });
    expect(mockQuery.mock.calls[0][0]).toMatch(/ON CONFLICT \(user_id, endpoint\) DO UPDATE/);
    expect(mockQuery.mock.calls[0][0]).toMatch(/created_at = NOW\(\)/);
  });

  it('keeps only my 10 newest subscriptions, deleting the oldest beyond that', async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    const res = await request(app).post('/api/push/subscribe').send({ subscription });
    expect(res.status).toBe(201);
    expect(mockQuery).toHaveBeenCalledTimes(2);
    const [sql, params] = mockQuery.mock.calls[1];
    expect(sql).toMatch(/DELETE FROM push_subscriptions/);
    expect(sql).toMatch(/ORDER BY created_at DESC/);
    expect(sql).toMatch(/LIMIT \$2/);
    expect(params).toEqual([ME_ID, 10]);
  });
});

describe('DELETE /api/push/unsubscribe', () => {
  it('only deletes my own subscription for the endpoint', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const res = await request(app)
      .delete('/api/push/unsubscribe')
      .send({ endpoint: subscription.endpoint });
    expect(res.status).toBe(200);
    expect(mockQuery.mock.calls[0][0]).toMatch(/user_id = \$2/);
    expect(mockQuery.mock.calls[0][1]).toEqual([subscription.endpoint, ME_ID]);
  });
});

describe('POST /api/push/subscribe rate limit (20 per 15 minutes per member)', () => {
  const realEnv = config.nodeEnv;
  beforeEach(() => {
    config.nodeEnv = 'production'; // the limiter is skipped under NODE_ENV=test
  });
  afterEach(() => {
    config.nodeEnv = realEnv;
  });

  it('answers 429 { error } after 20 requests, but only for that member', async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    for (let i = 0; i < 20; i++) {
      expect((await request(app).post('/api/push/subscribe').send({ subscription })).status).toBe(201);
    }
    const blocked = await request(app).post('/api/push/subscribe').send({ subscription });
    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({ error: 'Too many requests, please try again later' });

    mockMember({ id: TEAMMATE_ID });
    expect((await request(app).post('/api/push/subscribe').send({ subscription })).status).toBe(201);
  });
});

describe('GET /api/push/vapid-public-key', () => {
  it('stays public', async () => {
    const res = await request(app).get('/api/push/vapid-public-key');
    expect(res.status).toBe(200);
  });
});
