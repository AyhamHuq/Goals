import { config } from '../config';
import { pool } from '../db/pool';
import { logger } from '../logger';

const log = logger.child({ module: 'reporting' });

/** The read-only Postgres login Grafana's "Product usage" dashboard connects as. */
export const REPORTING_ROLE = 'grafana_ro';

/*
 * One DO block, so the whole thing is a single idempotent step. DDL cannot take bind parameters,
 * so the password is handed over as a transaction-local setting (a bound parameter of
 * set_config) and quoted by Postgres itself with format(%L): it never appears in SQL text built
 * here, and never in a log line.
 *
 * What the role can do: log in (at most 5 connections), read the views in the `reporting`
 * schema (and nothing else: no base table, no other schema), and only in read-only
 * transactions with a 10 s statement timeout. The views are owned by the migration's user, so
 * the role needs no access to the tables behind them.
 */
const ENSURE_ROLE_SQL = `
DO $reporting$
DECLARE
  pw text := current_setting('goals.reporting_password');
BEGIN
  BEGIN
    EXECUTE format('CREATE ROLE ${REPORTING_ROLE} LOGIN PASSWORD %L', pw);
  EXCEPTION WHEN duplicate_object OR unique_violation THEN
    -- already there (an earlier start, or another server starting at the same moment)
    EXECUTE format('ALTER ROLE ${REPORTING_ROLE} WITH LOGIN PASSWORD %L', pw);
  END;
  ALTER ROLE ${REPORTING_ROLE} CONNECTION LIMIT 5;
  ALTER ROLE ${REPORTING_ROLE} SET default_transaction_read_only = on;
  ALTER ROLE ${REPORTING_ROLE} SET statement_timeout = '10s';
  ALTER ROLE ${REPORTING_ROLE} SET idle_in_transaction_session_timeout = '30s';
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO ${REPORTING_ROLE}', current_database());
  GRANT USAGE ON SCHEMA reporting TO ${REPORTING_ROLE};
  GRANT SELECT ON ALL TABLES IN SCHEMA reporting TO ${REPORTING_ROLE};
  -- Nothing in public: not a table, not a sequence (PUBLIC never had any, this keeps it so)
  REVOKE ALL ON SCHEMA public FROM ${REPORTING_ROLE};
  REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${REPORTING_ROLE};
  REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM ${REPORTING_ROLE};
END
$reporting$`;

/**
 * Creates (or updates the password of) the read-only `grafana_ro` login and grants it the
 * `reporting` views. Runs on every start, like syncAdminRole; does nothing without
 * REPORTING_DB_PASSWORD, and never drops an existing role. A failure is logged, not thrown:
 * the dashboard is optional and must not stop the app from starting.
 */
export async function ensureReportingRole(password: string = config.reportingDbPassword): Promise<void> {
  if (!password) return;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('goals.reporting_password', $1, true)", [password]);
    await client.query(ENSURE_ROLE_SQL);
    await client.query('COMMIT');
    log.info({ role: REPORTING_ROLE }, 'reporting role ready');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    log.error({ err, role: REPORTING_ROLE }, 'could not set up the reporting role');
  } finally {
    client.release();
  }
}
