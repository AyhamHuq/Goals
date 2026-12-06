const mockConfig = { reportingDbPassword: '' };
jest.mock('../../config', () => ({ config: mockConfig }));
jest.mock('../../db/pool', () => ({ pool: { connect: jest.fn() } }));
const mockLog = { info: jest.fn(), error: jest.fn() };
jest.mock('../../logger', () => ({ logger: { child: () => mockLog } }));

import { pool } from '../../db/pool';
import { ensureReportingRole, REPORTING_ROLE } from '../reportingRoleService';

const SECRET = "p@ss-w0rd-with-'quote";
const mockClient = { query: jest.fn(), release: jest.fn() };

beforeEach(() => {
  jest.clearAllMocks();
  mockConfig.reportingDbPassword = '';
  mockClient.query.mockResolvedValue({ rows: [] });
  (pool.connect as jest.Mock).mockResolvedValue(mockClient);
});

describe('ensureReportingRole', () => {
  it('does nothing when no password is configured', async () => {
    await ensureReportingRole();
    expect(pool.connect).not.toHaveBeenCalled();
    expect(mockLog.info).not.toHaveBeenCalled();
  });

  it('creates or updates the role in one transaction', async () => {
    mockConfig.reportingDbPassword = SECRET;
    await ensureReportingRole();

    const sqls = mockClient.query.mock.calls.map((c) => c[0] as string);
    expect(sqls[0]).toBe('BEGIN');
    expect(sqls[sqls.length - 1]).toBe('COMMIT');
    const doBlock = sqls.find((s) => s.trimStart().startsWith('DO'))!;
    expect(doBlock).toContain(`CREATE ROLE ${REPORTING_ROLE}`);
    expect(doBlock).toContain('duplicate_object');
    expect(doBlock).toContain('ALTER ROLE');
    expect(doBlock).toContain('%L'); // Postgres quotes the password, not JS
    expect(doBlock).toContain('GRANT SELECT ON ALL TABLES IN SCHEMA reporting');
    expect(doBlock).toContain('REVOKE ALL ON SCHEMA public');
    expect(mockClient.release).toHaveBeenCalledTimes(1);
  });

  it('passes the password only as a bound parameter, never in SQL text or logs', async () => {
    mockConfig.reportingDbPassword = SECRET;
    await ensureReportingRole();

    for (const [sql] of mockClient.query.mock.calls) expect(sql).not.toContain(SECRET);
    const withParam = mockClient.query.mock.calls.filter((c) =>
      (c[1] as unknown[] | undefined)?.includes(SECRET),
    );
    expect(withParam).toHaveLength(1);
    expect(withParam[0][0]).toContain('set_config');
    expect(JSON.stringify(mockLog.info.mock.calls)).not.toContain(SECRET);
    expect(mockLog.info).toHaveBeenCalledTimes(1);
  });

  it('accepts an explicit password (used by tests)', async () => {
    await ensureReportingRole('explicit');
    expect(
      mockClient.query.mock.calls.some((c) => (c[1] as unknown[] | undefined)?.includes('explicit')),
    ).toBe(true);
  });

  it('logs a failure without the password, rolls back and does not throw', async () => {
    mockConfig.reportingDbPassword = SECRET;
    mockClient.query.mockImplementation(async (sql: string) => {
      if (sql.trimStart().startsWith('DO')) throw new Error('permission denied to create role');
      return { rows: [] };
    });
    await expect(ensureReportingRole()).resolves.toBeUndefined();
    expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
    expect(mockClient.release).toHaveBeenCalledTimes(1);
    expect(mockLog.error).toHaveBeenCalledTimes(1);
    const logged = JSON.stringify(mockLog.error.mock.calls, (_k, v) =>
      v instanceof Error ? v.message : v,
    );
    expect(logged).not.toContain(SECRET);
  });
});
