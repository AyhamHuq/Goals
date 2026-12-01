import request from 'supertest';

jest.mock('../../config', () => ({
  config: { sandbox: true, port: 3001, databaseUrl: 'test', nodeEnv: 'test' },
}));

jest.mock('../../db/pool', () => ({
  pool: { query: jest.fn(), connect: jest.fn() },
}));

jest.mock('../../db/migrate', () => ({
  runMigrations: jest.fn(),
}));

jest.mock('../../services/seedService', () => ({
  seedDatabase: jest.fn(),
}));

import { app } from '../../app';
import { pool } from '../../db/pool';
import { runMigrations } from '../../db/migrate';
import { seedDatabase } from '../../services/seedService';

const mockQuery = pool.query as jest.Mock;
const mockRunMigrations = runMigrations as jest.Mock;
const mockSeedDatabase = seedDatabase as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  mockQuery.mockResolvedValue({ rows: [] });
  mockSeedDatabase.mockResolvedValue(undefined);
});

describe('POST /api/sandbox/reset', () => {
  it('empties every data table, including logins and join requests, then re-seeds', async () => {
    const res = await request(app).post('/api/sandbox/reset');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    const sql = mockQuery.mock.calls[0][0] as string;
    expect(sql).toMatch(/^TRUNCATE /);
    for (const table of [
      'users',
      'groups',
      'goals',
      'category_units',
      'auth_user',
      'auth_verification',
      'group_join_requests',
      'profile_claims',
    ]) {
      expect(sql).toContain(table);
    }
    expect(mockSeedDatabase).toHaveBeenCalledTimes(1);
  });

  it('keeps the schema: no migration history wipe, no re-run of migrations', async () => {
    await request(app).post('/api/sandbox/reset');

    for (const [sql] of mockQuery.mock.calls) expect(sql).not.toContain('schema_migrations');
    expect(mockRunMigrations).not.toHaveBeenCalled();
  });

  it('forwards the error and does not re-seed when the truncate fails', async () => {
    mockQuery.mockRejectedValue(new Error('DB error'));

    const res = await request(app).post('/api/sandbox/reset');

    expect(res.status).toBe(500);
    expect(mockSeedDatabase).not.toHaveBeenCalled();
  });

  it('forwards the error when the re-seed fails', async () => {
    mockSeedDatabase.mockRejectedValue(new Error('seed error'));

    const res = await request(app).post('/api/sandbox/reset');

    expect(res.status).toBe(500);
  });
});
