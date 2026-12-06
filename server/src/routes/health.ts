import { Router } from 'express';
import type { Logger } from 'pino';
import { pool } from '../db/pool';
import { logger } from '../logger';

const HEALTH_TIMEOUT_MS = 2000;

export interface HealthRouterOptions {
  timeoutMs?: number;
  log?: Logger;
}

/**
 * GET /api/health: open, no session. Runs SELECT 1 through the pool, so a 200 means the whole
 * path (proxy, Express, database) works; it is the endpoint for an outside uptime probe. The
 * answer carries no detail (no version, timestamp or error text). The Docker healthcheck keeps
 * using /health, which does not touch the database.
 *
 * No rate limit, like the other open endpoints (/api/me, /api/auth-config): it is one cheap
 * query, and the proxy in front is where flood protection belongs.
 */
export function createHealthRouter({
  timeoutMs = HEALTH_TIMEOUT_MS,
  log = logger.child({ module: 'health' }),
}: HealthRouterOptions = {}): Router {
  const router = Router();
  router.get('/', async (_req, res) => {
    let timer: NodeJS.Timeout | undefined;
    try {
      const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error(`database did not answer in ${timeoutMs} ms`)),
          timeoutMs,
        );
      });
      await Promise.race([pool.query('SELECT 1'), timeout]);
      res.json({ status: 'ok' });
    } catch (err) {
      log.warn({ err }, 'health check failed');
      res.status(503).json({ status: 'unavailable' });
    } finally {
      clearTimeout(timer);
    }
  });
  return router;
}

export default createHealthRouter();
