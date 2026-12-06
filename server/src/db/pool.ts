import { Pool } from 'pg';
import { config } from '../config';
import { logger } from '../logger';
import { registerPoolMetrics } from '../metrics';

const log = logger.child({ module: 'db' });

export const pool = new Pool({
  connectionString: config.databaseUrl,
});

// An idle client can error (Postgres restarted, network dropped). Without a listener, Node
// treats that as an uncaught exception and the process exits. The pool discards the broken
// client and opens a new one on demand, so log it and carry on.
pool.on('error', (err) => {
  log.error({ err }, 'idle database client error');
});

registerPoolMetrics(pool);
