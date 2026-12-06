import { Request, Response, NextFunction } from 'express';
import { config } from '../config';
import { logger } from '../logger';

export function errorHandler(err: Error, req: Request, res: Response, _next: NextFunction): void {
  const status = (err as { status?: number }).status ?? 500;
  // The full error (message, stack) always goes to the log, under the request id; what the
  // client sees is decided below. 4xx errors are the caller's mistake, not ours: warn, not error.
  const log = req.log ?? logger;
  log[status >= 500 ? 'error' : 'warn']({ err, status }, 'request error');
  // Outside development a 5xx message can carry internals (e.g. Postgres text like
  // "invalid input syntax for type date"), so the client only gets a generic message, plus the
  // request id so a screenshot of it can be traced to the log line.
  if (status >= 500 && config.nodeEnv !== 'development') {
    res.status(status).json({ error: 'Internal server error', requestId: req.id });
    return;
  }
  res.status(status).json({ error: err.message || 'Internal Server Error' });
}
