/**
 * A pool for unit tests: `jest.mock('../../db/pool', () => jest.requireActual('../../test/mockPool').mockPool())`.
 * A transaction's queries go to the same `pool.query` mock, without its BEGIN, COMMIT and ROLLBACK.
 */
export function mockPool() {
  const query = jest.fn();
  const inTransaction = (sql: string, params?: unknown[]) =>
    /^(BEGIN|COMMIT|ROLLBACK)$/.test(sql) ? Promise.resolve({ rows: [] }) : query(sql, params);
  return { pool: { query, connect: async () => ({ query: inTransaction, release: () => undefined }) } };
}
