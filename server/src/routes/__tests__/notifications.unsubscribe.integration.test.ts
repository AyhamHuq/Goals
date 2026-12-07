/*
 * The one-click unsubscribe against real Postgres: the JSONB merge must switch off one category's
 * email and keep that category's push switch and every other category untouched.
 */
jest.mock('../../db/pool', () => {
  const { createTestPool } = jest.requireActual('../../test/db');
  return { pool: createTestPool() };
});
jest.mock('../../auth/currentMember', () => ({ getCurrentMember: jest.fn() }));

import request from 'supertest';
import { app } from '../../app';
import { pool } from '../../db/pool';
import { runMigrations } from '../../db/migrate';
import { signUnsubscribe } from '../../services/notifications/unsubscribe';
import { mockSignedOut } from '../../test/auth';
import { cleanTestDb, teardownTestDb } from '../../test/db';

let groupId: string;

async function addMember(channels: unknown | null): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(
    channels === null
      ? "INSERT INTO users (group_id, display_name) VALUES ($1, 'Sam') RETURNING id"
      : "INSERT INTO users (group_id, display_name, notification_channels) VALUES ($1, 'Sam', $2::jsonb) RETURNING id",
    channels === null ? [groupId] : [groupId, JSON.stringify(channels)],
  );
  return rows[0].id;
}

const channelsOf = async (id: string) =>
  (await pool.query<{ notification_channels: unknown }>('SELECT notification_channels FROM users WHERE id = $1', [id])).rows[0]
    .notification_channels;

const unsubscribe = (id: string, category: Parameters<typeof signUnsubscribe>[1]) =>
  request(app).post(`/api/notifications/unsubscribe?token=${signUnsubscribe(id, category)}`).type('form').send({ 'List-Unsubscribe': 'One-Click' });

beforeAll(async () => {
  await runMigrations();
});

beforeEach(async () => {
  await cleanTestDb(pool);
  groupId = (await pool.query<{ id: string }>("INSERT INTO groups (name) VALUES ('G') RETURNING id")).rows[0].id;
  mockSignedOut();
});

afterAll(async () => {
  await cleanTestDb(pool);
  await teardownTestDb(pool);
});

describe('POST /api/notifications/unsubscribe against Postgres', () => {
  it('starts from no overrides at all', async () => {
    const id = await addMember(null);
    expect((await unsubscribe(id, 'recap')).status).toBe(200);
    expect(await channelsOf(id)).toEqual({ recap: { email: false } });
  });

  it("keeps the category's push switch and every other category", async () => {
    const id = await addMember({ recap: { push: true, email: true }, pace: { push: false }, planning: { email: true } });
    expect((await unsubscribe(id, 'recap')).status).toBe(200);
    expect(await channelsOf(id)).toEqual({
      recap: { push: true, email: false },
      pace: { push: false },
      planning: { email: true },
    });
  });

  it('is idempotent', async () => {
    const id = await addMember({ welcome_back: { push: false } });
    await unsubscribe(id, 'welcome_back');
    await unsubscribe(id, 'welcome_back');
    expect(await channelsOf(id)).toEqual({ welcome_back: { push: false, email: false } });
  });

  it('repairs a category entry that is not an object', async () => {
    const id = await addMember({ planning: 'garbage' });
    await unsubscribe(id, 'planning');
    expect(await channelsOf(id)).toEqual({ planning: { email: false } });
  });

  it('only touches the member the token names', async () => {
    const sam = await addMember({});
    const other = await addMember({});
    await unsubscribe(sam, 'recap');
    expect(await channelsOf(other)).toEqual({});
  });
});
