/**
 * Sends crashes and failed API calls to POST /api/client-errors, so they reach the server logs
 * instead of vanishing on a family member's phone (see ARCHITECTURE.md, Observability).
 *
 * Privacy: only the page path (never the query string or hash, which can carry a reset token)
 * and the error text go out. The caps below match the server's limits.
 *
 * It must never make things worse: reportError never throws, sends each distinct error once per
 * page load, stops after MAX_REPORTS_PER_PAGE, and does not report its own failures.
 */

export type ClientErrorKind = 'render' | 'error' | 'unhandledrejection' | 'api';

export interface ReportInput {
  kind: ClientErrorKind;
  message: string;
  stack?: string;
  componentStack?: string;
  /** Defaults to location.pathname. Any query string or hash is dropped. */
  path?: string;
  /** The X-Request-Id of a failed API response, to find its server log lines. */
  requestId?: string;
  /** HTTP status of a failed API call (0 for no response). */
  status?: number;
}

export const REPORT_ENDPOINT = '/api/client-errors';
export const MAX_REPORTS_PER_PAGE = 20;

const MAX_MESSAGE = 1000;
const MAX_STACK = 8000;
const MAX_COMPONENT_STACK = 4000;
const MAX_PATH = 500;
const MAX_APP_VERSION = 64;

const seen = new Set<string>();
let sent = 0;

/** Forget what was reported. For tests. */
export function resetErrorReporter(): void {
  seen.clear();
  sent = 0;
}

function pathOnly(path: string): string {
  return path.split(/[?#]/)[0].slice(0, MAX_PATH);
}

/** The build's version if it exposes one (VITE_APP_VERSION), else undefined. */
function appVersion(): string | undefined {
  const version: string | undefined = import.meta.env.VITE_APP_VERSION;
  return version ? version.slice(0, MAX_APP_VERSION) : undefined;
}

function buildPayload(input: ReportInput, path: string): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    kind: input.kind,
    message: String(input.message ?? '').slice(0, MAX_MESSAGE),
    path,
  };
  if (input.stack) payload.stack = String(input.stack).slice(0, MAX_STACK);
  if (input.componentStack) {
    payload.componentStack = String(input.componentStack).slice(0, MAX_COMPONENT_STACK);
  }
  if (input.requestId) payload.requestId = input.requestId;
  if (typeof input.status === 'number') payload.status = input.status;
  const version = appVersion();
  if (version) payload.appVersion = version;
  return payload;
}

function send(json: string): void {
  // sendBeacon survives the page unloading; a Blob typed application/json is what the server's
  // JSON parser expects (a bare string would go out as text/plain).
  try {
    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.sendBeacon === 'function' &&
      navigator.sendBeacon(REPORT_ENDPOINT, new Blob([json], { type: 'application/json' }))
    ) {
      return;
    }
  } catch {
    // fall through to fetch
  }
  try {
    void fetch(REPORT_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: json,
      keepalive: true,
      credentials: 'same-origin',
    }).catch(() => undefined);
  } catch {
    // Nothing left to try. Never report a failure to report.
  }
}

export function reportError(input: ReportInput): void {
  try {
    if (sent >= MAX_REPORTS_PER_PAGE) return;
    const path = pathOnly(input.path ?? window.location.pathname);
    const key = `${input.kind}\n${input.message}\n${path}`;
    if (seen.has(key)) return;
    seen.add(key);
    sent += 1;
    send(JSON.stringify(buildPayload(input, path)));
  } catch {
    // Never throw from an error handler.
  }
}

/** Errors that say nothing useful: browsers raise these without any bug in our code. */
function isNoise(message: string, error: unknown): boolean {
  // A cross-origin script error is reported as just "Script error." with no error object
  if (message === 'Script error.' && !error) return true;
  return message.includes('ResizeObserver loop');
}

/**
 * Reports uncaught errors and unhandled promise rejections. Returns a function that removes
 * the listeners. API failures are reported by the axios interceptor, with their request id, so
 * a rejection that is an axios error is skipped here to avoid reporting it twice.
 */
export function installGlobalErrorHandlers(): () => void {
  const onError = (event: ErrorEvent) => {
    if (isNoise(event.message ?? '', event.error)) return;
    const err = event.error as { stack?: unknown } | null | undefined;
    reportError({
      kind: 'error',
      message: event.message || 'Unknown error',
      stack: typeof err?.stack === 'string' ? err.stack : undefined,
    });
  };

  const onRejection = (event: Event) => {
    const reason = (event as { reason?: unknown }).reason;
    if (isAxiosLike(reason)) return;
    const err = reason as { message?: unknown; stack?: unknown } | null | undefined;
    const message =
      reason instanceof Error || typeof err?.message === 'string'
        ? String(err?.message)
        : String(reason);
    if (isNoise(message, reason)) return;
    reportError({
      kind: 'unhandledrejection',
      message: message || 'Unhandled promise rejection',
      stack: typeof err?.stack === 'string' ? err.stack : undefined,
    });
  };

  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
  return () => {
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
  };
}

function isAxiosLike(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { isAxiosError?: unknown }).isAxiosError === true
  );
}
