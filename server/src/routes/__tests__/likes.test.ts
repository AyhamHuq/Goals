import request from 'supertest';
import { app } from '../../app';

jest.mock('../../db/pool', () => ({
  pool: { query: jest.fn() },
}));
jest.mock('../../auth/currentMember', () => ({ getCurrentMember: jest.fn() }));

jest.mock('../../services/notifications/dispatcher', () => ({
  ...jest.requireActual('../../services/notifications/dispatcher'),
  deliver: jest.fn(),
}));

import { pool } from '../../db/pool';
import { deliver } from '../../services/notifications/dispatcher';
import { mockMember, ME_ID, MY_GROUP_ID, TEAMMATE_ID } from '../../test/auth';

const mockQuery = pool.query as jest.Mock;
const mockPush = deliver as jest.Mock;

const GOAL_ID = '00000000-0000-4000-8000-000000000001';
const OTHER_LIKER_ID = '00000000-0000-4000-8000-000000000003';
const FOREIGN_USER_ID = '999e4567-e89b-12d3-a456-426614174000';
const DATE = '2026-04-11';

// What the goal lookup returns: the owner is a teammate named Alice, I (the liker) am Bob
const GOAL = {
  id: GOAL_ID,
  user_id: TEAMMATE_ID,
  title: 'Running',
  owner_name: 'Alice',
  liker_name: 'Bob',
};

beforeEach(() => {
  mockQuery.mockReset();
  mockPush.mockReset();
  mockPush.mockResolvedValue({ outcome: 'sent' });
  mockMember();
});

describe('GET /api/likes/goal/:goalId', () => {
  it('returns likes grouped by date for a goal in my group', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{}] }) // goal is in my group
      .mockResolvedValueOnce({
        rows: [
          { liked_for: '2026-04-10', liker_user_id: ME_ID },
          { liked_for: '2026-04-10', liker_user_id: TEAMMATE_ID },
          { liked_for: '2026-04-11', liker_user_id: ME_ID },
        ],
      });

    const res = await request(app).get(`/api/likes/goal/${GOAL_ID}`);
    expect(res.status).toBe(200);
    expect(res.body.likes_by_date['2026-04-10']).toEqual([ME_ID, TEAMMATE_ID]);
    expect(res.body.likes_by_date['2026-04-11']).toEqual([ME_ID]);
    expect(mockQuery.mock.calls[0][1]).toEqual([GOAL_ID, MY_GROUP_ID]);
  });

  it('returns empty object when no likes exist', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{}] }).mockResolvedValueOnce({ rows: [] });
    const res = await request(app).get(`/api/likes/goal/${GOAL_ID}`);
    expect(res.status).toBe(200);
    expect(res.body.likes_by_date).toEqual({});
  });

  it("returns 404 for another group's goal without reading its likes", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const res = await request(app).get(`/api/likes/goal/${GOAL_ID}`);
    expect(res.status).toBe(404);
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });
});

describe('POST /api/likes', () => {
  function mockLikeCreate(opts: { alreadyLiked?: boolean } = {}) {
    mockQuery
      .mockResolvedValueOnce({ rows: [GOAL] }) // goal lookup (same group, with names)
      .mockResolvedValueOnce({
        // insert
        rows: opts.alreadyLiked ? [] : [{ id: 'like-1' }],
        rowCount: opts.alreadyLiked ? 0 : 1,
      })
      .mockResolvedValueOnce({ rows: [{ liker_user_id: ME_ID }] }); // current likers
  }

  it('creates a like as me and returns 201 with like_count and liked_by', async () => {
    mockLikeCreate();
    const res = await request(app).post('/api/likes').send({ goal_id: GOAL_ID, date: DATE });

    expect(res.status).toBe(201);
    expect(res.body.like_count).toBe(1);
    expect(res.body.liked_by).toContain(ME_ID);
    expect(mockQuery.mock.calls[0][1]).toEqual([GOAL_ID, MY_GROUP_ID, ME_ID]);
    expect(mockQuery.mock.calls[1][1]).toEqual([GOAL_ID, DATE, ME_ID]);
  });

  it('ignores a liker_user_id in the body (cannot like as someone else)', async () => {
    mockLikeCreate();
    await request(app)
      .post('/api/likes')
      .send({ goal_id: GOAL_ID, liker_user_id: OTHER_LIKER_ID, date: DATE });
    expect(mockQuery.mock.calls[1][1]).toEqual([GOAL_ID, DATE, ME_ID]);
  });

  it('returns 200 if already liked (idempotent)', async () => {
    mockLikeCreate({ alreadyLiked: true });
    const res = await request(app).post('/api/likes').send({ goal_id: GOAL_ID, date: DATE });

    expect(res.status).toBe(200);
    expect(res.body.liked_by).toContain(ME_ID);
  });

  it('sends a push notification to the goal owner on new like', async () => {
    mockLikeCreate();
    await request(app).post('/api/likes').send({ goal_id: GOAL_ID, date: DATE });

    // push is fire-and-forget; wait a tick
    await new Promise((r) => setImmediate(r));
    expect(mockPush).toHaveBeenCalledWith(
      TEAMMATE_ID,
      expect.objectContaining({
        kind: 'like',
        channel: 'push',
        dedupeKey: `like:${GOAL_ID}:${ME_ID}:${DATE}`,
        goalId: GOAL_ID,
        title: expect.stringContaining('Bob'),
        body: expect.stringContaining('Alice'),
      }),
    );
  });

  it('does not send push notification when already liked', async () => {
    mockLikeCreate({ alreadyLiked: true });
    await request(app).post('/api/likes').send({ goal_id: GOAL_ID, date: DATE });

    await new Promise((r) => setImmediate(r));
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('returns 400 when the goal is my own', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ ...GOAL, user_id: ME_ID }] });
    const res = await request(app).post('/api/likes').send({ goal_id: GOAL_ID, date: DATE });

    expect(res.status).toBe(400);
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });

  it('returns 404 for a goal outside my group (or one that does not exist)', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const res = await request(app).post('/api/likes').send({ goal_id: GOAL_ID, date: DATE });

    expect(res.status).toBe(404);
    expect(mockQuery).toHaveBeenCalledTimes(1);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('returns 400 when goal_id is missing', async () => {
    const res = await request(app).post('/api/likes').send({ date: DATE });
    expect(res.status).toBe(400);
  });

  it('returns 400 when date format is invalid', async () => {
    const res = await request(app)
      .post('/api/likes')
      .send({ goal_id: GOAL_ID, date: 'not-a-date' });
    expect(res.status).toBe(400);
  });
});

describe('DELETE /api/likes', () => {
  it('removes my like and returns 200 with updated like_count', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{}] }) // goal is in my group
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // delete
      .mockResolvedValueOnce({ rows: [] }); // current likers (empty)
    const res = await request(app).delete('/api/likes').send({ goal_id: GOAL_ID, date: DATE });

    expect(res.status).toBe(200);
    expect(res.body.like_count).toBe(0);
    expect(res.body.liked_by).toEqual([]);
    expect(mockQuery.mock.calls[1][1]).toEqual([GOAL_ID, DATE, ME_ID]);
  });

  it('only ever deletes my own like, whatever liker_user_id says', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{}] })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 })
      .mockResolvedValueOnce({ rows: [] });
    await request(app)
      .delete('/api/likes')
      .send({ goal_id: GOAL_ID, liker_user_id: FOREIGN_USER_ID, date: DATE });
    expect(mockQuery.mock.calls[1][1]).toEqual([GOAL_ID, DATE, ME_ID]);
  });

  it('returns 404 for a goal outside my group', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const res = await request(app).delete('/api/likes').send({ goal_id: GOAL_ID, date: DATE });
    expect(res.status).toBe(404);
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });

  it('is idempotent when the like does not exist', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{}] })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 }) // nothing deleted
      .mockResolvedValueOnce({ rows: [] });
    const res = await request(app).delete('/api/likes').send({ goal_id: GOAL_ID, date: DATE });
    expect(res.status).toBe(200);
  });

  it('returns 400 when goal_id is missing', async () => {
    const res = await request(app).delete('/api/likes').send({ date: DATE });
    expect(res.status).toBe(400);
  });
});
