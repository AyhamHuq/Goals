import request from 'supertest';
import { app } from '../../app';

jest.mock('../../db/pool', () => ({ pool: { query: jest.fn() } }));
jest.mock('../../auth/currentMember', () => ({ getCurrentMember: jest.fn() }));

import { pool } from '../../db/pool';
import { signUnsubscribe } from '../../services/notifications/unsubscribe';
import { mockSignedOut, ME_ID } from '../../test/auth';

const mockQuery = pool.query as jest.Mock;
const updates = () => mockQuery.mock.calls.filter((c) => /UPDATE users/.test(String(c[0])));

const token = signUnsubscribe(ME_ID, 'recap');
const url = `/api/notifications/unsubscribe?token=${token}`;

beforeEach(() => {
  mockQuery.mockReset();
  mockQuery.mockResolvedValue({ rows: [], rowCount: 1 });
  mockSignedOut(); // no session at all: the token is the credential
});

describe('GET /api/notifications/unsubscribe', () => {
  it('shows a confirm page with a POST button and changes nothing', async () => {
    const res = await request(app).get(url);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.headers['cache-control']).toMatch(/no-store/);
    expect(res.text).toContain('Weekly recap');
    expect(res.text).toMatch(/<form method="post" action="\/api\/notifications\/unsubscribe\?token=/);
    expect(res.text).toContain('Turn off this email');
    expect(mockQuery).not.toHaveBeenCalled(); // link scanners prefetch GETs
  });

  it('answers a 400 page for a bad or missing token', async () => {
    for (const bad of ['/api/notifications/unsubscribe', '/api/notifications/unsubscribe?token=nope', `${url}x`]) {
      const res = await request(app).get(bad);
      expect(res.status).toBe(400);
      expect(res.headers['content-type']).toMatch(/text\/html/);
      expect(res.text).toContain('link');
    }
    expect(mockQuery).not.toHaveBeenCalled();
  });
});

describe('POST /api/notifications/unsubscribe', () => {
  it("one-click turns off only that category's email and keeps the push switch", async () => {
    const res = await request(app).post(url).type('form').send({ 'List-Unsubscribe': 'One-Click' });
    expect(res.status).toBe(200);
    expect(res.text).toContain('Weekly recap');
    expect(updates()).toHaveLength(1);
    const [sql, values] = updates()[0];
    expect(sql).toMatch(/jsonb_set/);
    expect(sql).toContain('{"email": false}');
    expect(sql).not.toMatch(/push/); // the push switch is merged, never written
    expect(values).toEqual([ME_ID, 'recap']);
  });

  it('works for the confirm page form too (no body needed)', async () => {
    expect((await request(app).post(url)).status).toBe(200);
  });

  it('answers 200 even when the member is gone', async () => {
    mockQuery.mockResolvedValue({ rows: [], rowCount: 0 });
    expect((await request(app).post(url)).status).toBe(200);
  });

  it('answers 400 and writes nothing for a bad token', async () => {
    const res = await request(app).post('/api/notifications/unsubscribe?token=bad');
    expect(res.status).toBe(400);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('writes the category the token names, nothing else', async () => {
    await request(app).post(`/api/notifications/unsubscribe?token=${signUnsubscribe(ME_ID, 'planning')}`);
    expect(updates()[0][1]).toEqual([ME_ID, 'planning']);
  });
});

describe('the rest of /api/notifications still needs a member', () => {
  it('answers 401 for preferences when signed out', async () => {
    expect((await request(app).get('/api/notifications/preferences')).status).toBe(401);
  });
});
