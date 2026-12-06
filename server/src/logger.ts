import pino, { DestinationStream, Logger, LoggerOptions } from 'pino';
import { config } from './config';

/**
 * Keys that must never reach a log line: session cookies, credentials and personal data.
 * Wildcards cover one nesting level each, so `*.email` is `user.email` and `*.*.email` is
 * `body.user.email`. Log member UUIDs instead of identities (see ARCHITECTURE.md, Observability).
 */
export const REDACT_PATHS = [
  'req.headers.cookie',
  'req.headers.authorization',
  'res.headers["set-cookie"]',
  'headers.cookie',
  'headers.authorization',
  'email',
  '*.email',
  '*.*.email',
  'password',
  '*.password',
  '*.*.password',
  'token',
  '*.token',
  '*.*.token',
  // A Web Push endpoint URL is a bearer capability to notify a device; web-push errors carry it
  'endpoint',
  '*.endpoint',
];

export interface CreateLoggerOptions {
  /** Defaults to config.logLevel. */
  level?: string;
  /** Where lines go; defaults to stdout. Tests pass `{ write }` to capture lines. */
  destination?: DestinationStream;
}

/** Readable output for local development. pino-pretty is a dev dependency, so fall back to JSON when it is missing. */
function prettyStream(): DestinationStream | undefined {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const pretty = require('pino-pretty') as typeof import('pino-pretty');
    return pretty({
      colorize: true,
      sync: true, // a fatal line must be written before process.exit
      ignore: 'service,env',
      translateTime: 'SYS:HH:MM:ss.l',
    });
  } catch {
    return undefined;
  }
}

/** Level names pino accepts. It throws on any other, which would stop the server from starting. */
const LEVELS = new Set([...Object.keys(pino.levels.values), 'silent']);

export function createLogger({
  // `?? 'silent'` only matters for tests that mock ../config without logLevel
  level = config.logLevel ?? 'silent',
  destination,
}: CreateLoggerOptions = {}): Logger {
  const wanted = level.trim().toLowerCase();
  const known = LEVELS.has(wanted);
  const options: LoggerOptions = {
    level: known ? wanted : 'info',
    base: { env: config.nodeEnv, service: 'server' },
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: { level: (label) => ({ level: label }) },
    redact: { paths: REDACT_PATHS, censor: '[Redacted]' },
  };
  const stream = destination ?? (config.nodeEnv === 'development' ? prettyStream() : undefined);
  const log = stream ? pino(options, stream) : pino(options);
  // A typo in LOG_LEVEL should cost a warning, not the app
  if (!known) log.warn({ logLevel: level }, 'unknown LOG_LEVEL, logging at info');
  return log;
}

/**
 * The root logger. Give each module its own child so lines say where they came from:
 *   const log = logger.child({ module: 'push' });
 *   log.error({ err, userId }, 'push failed');
 * Pass errors as `{ err }` so the stack is serialised, and ids as fields, not interpolated text.
 */
export const logger = createLogger();
