import request from 'supertest';
import { app } from '../../app';

jest.mock('../../db/pool', () => ({
  pool: { query: jest.fn() },
}));
jest.mock('../../auth/currentMember', () => ({ getCurrentMember: jest.fn() }));

import { pool } from '../../db/pool';
import { mockMember, ME_ID, MY_GROUP_ID, TEAMMATE_ID } from '../../test/auth';

const mockQuery = pool.query as jest.Mock;

beforeEach(() => {
  mockQuery.mockReset();
  mockMember();
});

describe('GET /api/users', () => {
  it('returns the members of my group ordered by sort_order', async () => {
    const users = [
      { id: ME_ID, display_name: 'Alice', sort_order: 0 },
      { id: TEAMMATE_ID, display_name: 'Bob', sort_order: 1 },
    ];
    mockQuery.mockResolvedValueOnce({ rows: users });

    const res = await request(app).get('/api/users');
    expect(res.status).toBe(200);
    expect(res.body).toEqual(users);
    expect(mockQuery.mock.calls[0][1]).toEqual([MY_GROUP_ID]);
  });

  it('does not select auth_user_id', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await request(app).get('/api/users');
    expect(mockQuery.mock.calls[0][0]).not.toMatch(/auth_user_id/);
  });

  it('ignores a group_id query param (always my group)', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await request(app).get('/api/users?group_id=99999999-9999-4999-8999-999999999999');
    expect(mockQuery.mock.calls[0][1]).toEqual([MY_GROUP_ID]);
  });

  it('returns empty array when no users', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const res = await request(app).get('/api/users');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });
});

describe('PATCH /api/users/:id/touch', () => {
  it('updates last_active_at for me', async () => {
    const user = { id: ME_ID, last_active_at: new Date().toISOString() };
    mockQuery.mockResolvedValueOnce({ rows: [user] });

    const res = await request(app).patch(`/api/users/${ME_ID}/touch`);
    expect(res.status).toBe(200);
    expect(res.body.id).toBe(ME_ID);
    expect(mockQuery.mock.calls[0][1]).toEqual([ME_ID, null]);
  });

  it('saves a valid time zone from the browser', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ id: ME_ID, timezone: 'Asia/Kolkata' }] });
    const res = await request(app).patch(`/api/users/${ME_ID}/touch`).send({ timezone: 'Asia/Kolkata' });
    expect(res.status).toBe(200);
    expect(mockQuery.mock.calls[0][0]).toMatch(/timezone/);
    expect(mockQuery.mock.calls[0][1]).toEqual([ME_ID, 'Asia/Kolkata']);
  });

  it.each([['Not/AZone'], [''], [42], [{ a: 1 }], ['x'.repeat(80)]])(
    'ignores a bad time zone (%p) and still touches',
    async (timezone) => {
      mockQuery.mockResolvedValueOnce({ rows: [{ id: ME_ID }] });
      const res = await request(app).patch(`/api/users/${ME_ID}/touch`).send({ timezone });
      expect(res.status).toBe(200);
      expect(mockQuery.mock.calls[0][1]).toEqual([ME_ID, null]);
    },
  );

  it("returns 404 for someone else's id without touching the database", async () => {
    const res = await request(app).patch(`/api/users/${TEAMMATE_ID}/touch`);
    expect(res.status).toBe(404);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('returns 404 when my row has gone', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const res = await request(app).patch(`/api/users/${ME_ID}/touch`);
    expect(res.status).toBe(404);
  });
});

describe('PATCH /api/users/:id/preferences', () => {
  it('updates push_reminders_enabled for me', async () => {
    const updated = { id: ME_ID, push_reminders_enabled: true, reminder_hour: 20 };
    mockQuery.mockResolvedValueOnce({ rows: [updated] });

    const res = await request(app)
      .patch(`/api/users/${ME_ID}/preferences`)
      .send({ push_reminders_enabled: true });
    expect(res.status).toBe(200);
    expect(res.body.push_reminders_enabled).toBe(true);
    expect(mockQuery.mock.calls[0][1]).toEqual([true, ME_ID]);
  });

  it("returns 404 for someone else's id without touching the database", async () => {
    const res = await request(app)
      .patch(`/api/users/${TEAMMATE_ID}/preferences`)
      .send({ push_reminders_enabled: true });
    expect(res.status).toBe(404);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('updates my reminder_hour', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ id: ME_ID, push_reminders_enabled: true, reminder_hour: 9 }] });
    const res = await request(app)
      .patch(`/api/users/${ME_ID}/preferences`)
      .send({ reminder_hour: 9 });
    expect(res.status).toBe(200);
    expect(res.body.reminder_hour).toBe(9);
    expect(mockQuery.mock.calls[0][1]).toEqual([9, ME_ID]);
  });

  it('updates both preferences at once', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ id: ME_ID }] });
    await request(app).patch(`/api/users/${ME_ID}/preferences`).send({ push_reminders_enabled: false, reminder_hour: 0 });
    expect(mockQuery.mock.calls[0][1]).toEqual([false, 0, ME_ID]);
  });

  it.each([24, -1, 7.5, '8'])('returns 400 for reminder_hour %p', async (hour) => {
    const res = await request(app).patch(`/api/users/${ME_ID}/preferences`).send({ reminder_hour: hour });
    expect(res.status).toBe(400);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('returns 400 when body is empty', async () => {
    const res = await request(app).patch(`/api/users/${ME_ID}/preferences`).send({});
    expect(res.status).toBe(400);
  });
});
