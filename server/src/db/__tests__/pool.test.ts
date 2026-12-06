const mockLogLines: string[] = [];
jest.mock('../../logger', () => {
  const actual = jest.requireActual('../../logger');
  return {
    ...actual,
    logger: actual.createLogger({
      level: 'trace',
      destination: { write: (line: string) => mockLogLines.push(line) },
    }),
  };
});

import { pool } from '../pool';
import { registry } from '../../metrics';

afterAll(async () => {
  await pool.end();
});

describe('the Postgres pool', () => {
  it('logs an idle client error instead of crashing the process', () => {
    expect(pool.listenerCount('error')).toBeGreaterThan(0);
    expect(() =>
      pool.emit('error', new Error('terminating connection due to administrator command')),
    ).not.toThrow();
    const line = JSON.parse(mockLogLines[mockLogLines.length - 1]);
    expect(line).toMatchObject({ level: 'error', module: 'db', msg: 'idle database client error' });
    expect(line.err.message).toContain('administrator command');
  });

  it('feeds goals_db_pool_connections from its own counts', async () => {
    const metric = (await registry.getMetricsAsJSON()).find(
      (m) => m.name === 'goals_db_pool_connections',
    );
    const byState = Object.fromEntries(metric!.values.map((v) => [v.labels.state, v.value]));
    expect(byState).toEqual({
      total: pool.totalCount,
      idle: pool.idleCount,
      waiting: pool.waitingCount,
    });
  });
});
