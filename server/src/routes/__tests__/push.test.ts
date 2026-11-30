import request from 'supertest';
import { app } from '../../app';

jest.mock('../../db/pool', () => ({
  pool: { query: jest.fn() },
}));
jest.mock('../../auth/currentMember', () => ({ getCurrentMember: jest.fn() }));

import { pool } from '../../db/pool';
import { mockMember, ME_ID } from '../../test/auth';

const mockQuery = pool.query as jest.Mock;

const FOREIGN_USER_ID = '999e4567-e89b-12d3-a456-426614174000';
const subscription = {
  endpoint: 'https://push.example.com/abc',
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

describe('GET /api/push/vapid-public-key', () => {
  it('stays public', async () => {
    const res = await request(app).get('/api/push/vapid-public-key');
    expect(res.status).toBe(200);
  });
});
