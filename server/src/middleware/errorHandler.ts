import { Request, Response, NextFunction } from 'express';
import { config } from '../config';

export function errorHandler(
  err: Error,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  // The full error (message, stack) always goes to the log; what the client sees is decided below.
  console.error(err.stack);
  const status = (err as { status?: number }).status ?? 500;
  // Outside development a 5xx message can carry internals (e.g. Postgres text like
  // "invalid input syntax for type date"), so the client only gets a generic message.
  if (status >= 500 && config.nodeEnv !== 'development') {
    res.status(status).json({ error: 'Internal server error' });
    return;
  }
  res.status(status).json({ error: err.message || 'Internal Server Error' });
}
