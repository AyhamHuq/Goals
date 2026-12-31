import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  reportError,
  resetErrorReporter,
  installGlobalErrorHandlers,
  MAX_PRACTICE_REPORTS_PER_PAGE,
  MAX_REPORTS_PER_PAGE,
  REPORT_ENDPOINT,
} from '../errorReporter';
import { setPractice } from '../../practice/practiceMode';

const sendBeacon = vi.fn<(url: string, data?: BodyInit | null) => boolean>();
const fetchMock = vi.fn();

function readBlob(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

/** The JSON payload of the Nth beacon. */
async function beaconPayload(n = 0): Promise<Record<string, unknown>> {
  return JSON.parse(await readBlob(sendBeacon.mock.calls[n][1] as Blob));
}

beforeEach(() => {
  resetErrorReporter();
  sendBeacon.mockReset().mockReturnValue(true);
  fetchMock.mockReset().mockResolvedValue({ ok: true });
  Object.defineProperty(navigator, 'sendBeacon', { value: sendBeacon, configurable: true });
  vi.stubGlobal('fetch', fetchMock);
  window.history.replaceState({}, '', '/dashboard');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('reportError', () => {
  it('sends a JSON blob to /api/client-errors with sendBeacon', async () => {
    reportError({ kind: 'error', message: 'boom', stack: 'Error: boom\n at x' });
    expect(sendBeacon).toHaveBeenCalledTimes(1);
    const [url, body] = sendBeacon.mock.calls[0];
    expect(url).toBe(REPORT_ENDPOINT);
    expect(REPORT_ENDPOINT).toBe('/api/client-errors');
    expect((body as Blob).type).toBe('application/json');
    expect(await beaconPayload()).toEqual({
      kind: 'error',
      message: 'boom',
      stack: 'Error: boom\n at x',
      path: '/dashboard',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends only the path, never the query string or hash', async () => {
    window.history.replaceState({}, '', '/reset-password?token=secret#frag');
    reportError({ kind: 'error', message: 'boom' });
    const payload = await beaconPayload();
    expect(payload.path).toBe('/reset-password');
    expect(JSON.stringify(payload)).not.toContain('secret');
  });

  it.each([
    ['/claim/abc123secret', '/claim/:token'],
    ['/join/INVITE99', '/join/:code'],
    ['/Claim/abc123secret/', '/Claim/:token/'],
  ])('replaces the secret in the page path %s', async (page, expected) => {
    window.history.replaceState({}, '', page);
    reportError({ kind: 'render', message: 'boom' });
    expect((await beaconPayload()).path).toBe(expected);
  });

  it('replaces a claim token or invite code in an API path and in the message naming it', async () => {
    reportError({
      kind: 'api',
      message: 'POST /api/claims/abc123secret failed with 500',
      path: '/api/claims/abc123secret',
    });
    reportError({
      kind: 'api',
      message: 'GET /api/groups/lookup/INVITE99 got no response',
      path: '/api/groups/lookup/INVITE99',
    });
    expect(await beaconPayload(0)).toMatchObject({
      path: '/api/claims/:token',
      message: 'POST /api/claims/:token failed with 500',
    });
    expect(await beaconPayload(1)).toMatchObject({
      path: '/api/groups/lookup/:code',
      message: 'GET /api/groups/lookup/:code got no response',
    });
  });

  it('replaces them in the stack and component stack too', async () => {
    reportError({
      kind: 'render',
      message: 'Claim failed for https://goals.example.com/claim/abc123secret',
      stack: 'Error: Claim failed for https://goals.example.com/claim/abc123secret\n at x',
      componentStack: '\n    at JoinPage (/join/INVITE99)',
    });
    const text = JSON.stringify(await beaconPayload());
    expect(text).not.toContain('abc123secret');
    expect(text).not.toContain('INVITE99');
    expect(text).toContain('/claim/:token');
    expect(text).toContain('/join/:code');
  });

  it('leaves paths without a secret alone', async () => {
    reportError({
      kind: 'api',
      message: 'POST /api/groups/join failed with 500',
      path: '/api/groups/join',
    });
    reportError({ kind: 'render', message: 'x', path: '/members/types/goal/42' });
    expect(await beaconPayload(0)).toMatchObject({
      path: '/api/groups/join',
      message: 'POST /api/groups/join failed with 500',
    });
    expect((await beaconPayload(1)).path).toBe('/members/types/goal/42');
  });

  it('strips a query string from an explicit path too', async () => {
    reportError({ kind: 'api', message: 'x', path: '/api/goals?token=secret' });
    expect((await beaconPayload()).path).toBe('/api/goals');
  });

  it('includes requestId, status, componentStack when given', async () => {
    reportError({
      kind: 'api',
      message: 'GET /api/goals failed',
      requestId: 'abc-123',
      status: 500,
      componentStack: '\n at Goals',
    });
    expect(await beaconPayload()).toMatchObject({
      requestId: 'abc-123',
      status: 500,
      componentStack: '\n at Goals',
    });
  });

  it('truncates long fields to the server caps', async () => {
    reportError({
      kind: 'render',
      message: 'm'.repeat(5000),
      stack: 's'.repeat(20000),
      componentStack: 'c'.repeat(20000),
      path: '/' + 'p'.repeat(2000),
    });
    const payload = await beaconPayload();
    expect((payload.message as string).length).toBe(1000);
    expect((payload.stack as string).length).toBe(8000);
    expect((payload.componentStack as string).length).toBe(4000);
    expect((payload.path as string).length).toBe(500);
  });

  it('omits the app version when the build does not expose one, includes it when it does', async () => {
    reportError({ kind: 'error', message: 'a' });
    expect(await beaconPayload(0)).not.toHaveProperty('appVersion');

    vi.stubEnv('VITE_APP_VERSION', '1.2.3');
    reportError({ kind: 'error', message: 'b' });
    expect((await beaconPayload(1)).appVersion).toBe('1.2.3');
  });

  it('sends the same kind + message + path once per session', () => {
    reportError({ kind: 'error', message: 'boom' });
    reportError({ kind: 'error', message: 'boom' });
    expect(sendBeacon).toHaveBeenCalledTimes(1);

    reportError({ kind: 'error', message: 'different' });
    reportError({ kind: 'render', message: 'boom' });
    window.history.replaceState({}, '', '/history');
    reportError({ kind: 'error', message: 'boom' });
    expect(sendBeacon).toHaveBeenCalledTimes(4);
  });

  it(`stops after ${MAX_REPORTS_PER_PAGE} reports per page load`, () => {
    for (let i = 0; i < MAX_REPORTS_PER_PAGE + 10; i++) {
      reportError({ kind: 'error', message: `error ${i}` });
    }
    expect(sendBeacon).toHaveBeenCalledTimes(MAX_REPORTS_PER_PAGE);
  });

  it('falls back to fetch with keepalive and same-origin credentials when sendBeacon is missing', async () => {
    Object.defineProperty(navigator, 'sendBeacon', { value: undefined, configurable: true });
    reportError({ kind: 'error', message: 'boom' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/client-errors');
    expect(init).toMatchObject({
      method: 'POST',
      keepalive: true,
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
    });
    expect(JSON.parse(init.body)).toMatchObject({ kind: 'error', message: 'boom' });
  });

  it('falls back to fetch when sendBeacon refuses the payload', () => {
    sendBeacon.mockReturnValue(false);
    reportError({ kind: 'error', message: 'boom' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('falls back to fetch when sendBeacon throws', () => {
    sendBeacon.mockImplementation(() => {
      throw new Error('no beacon for you');
    });
    expect(() => reportError({ kind: 'error', message: 'boom' })).not.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('never throws, whatever fails, and never reports its own failures', async () => {
    sendBeacon.mockImplementation(() => {
      throw new Error('beacon failed');
    });
    fetchMock.mockImplementation(() => {
      throw new Error('fetch threw synchronously');
    });
    expect(() => reportError({ kind: 'error', message: 'boom' })).not.toThrow();

    fetchMock.mockReset().mockRejectedValue(new Error('network down'));
    const unhandled = vi.fn();
    window.addEventListener('unhandledrejection', unhandled);
    expect(() => reportError({ kind: 'error', message: 'boom 2' })).not.toThrow();
    await new Promise((r) => setTimeout(r, 0));
    window.removeEventListener('unhandledrejection', unhandled);
    expect(unhandled).not.toHaveBeenCalled();
    // one fetch per report: a failed send is not retried or re-reported
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not throw on odd input', () => {
    expect(() =>
      reportError({ kind: 'error', message: undefined as unknown as string }),
    ).not.toThrow();
    expect(() => reportError(null as never)).not.toThrow();
  });
});

describe('in the practice family', () => {
  const enter = (chapter: string) => setPractice(() => Promise.reject(new Error('not used')), chapter);
  beforeEach(() => enter('basics'));
  afterEach(() => setPractice(null));

  it('sends a render crash as usual, with the chapter it happened in', async () => {
    reportError({ kind: 'render', message: 'boom', stack: 'Error: boom', componentStack: 'at Card' });
    expect(await beaconPayload()).toEqual({
      kind: 'render',
      message: 'boom',
      stack: 'Error: boom',
      componentStack: 'at Card',
      path: '/dashboard',
      practice: 'basics',
    });
    expect(sendBeacon.mock.calls[0][0]).toBe(REPORT_ENDPOINT);
  });

  it.each(['error', 'unhandledrejection', 'api'] as const)('sends nothing for %s', (kind) => {
    reportError({ kind, message: 'boom' });
    expect(sendBeacon).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it(`stops after ${MAX_PRACTICE_REPORTS_PER_PAGE}, which take none of the real page's`, () => {
    expect(MAX_PRACTICE_REPORTS_PER_PAGE).toBe(5);
    for (let i = 0; i < 10; i++) reportError({ kind: 'render', message: `crash ${i}` });
    expect(sendBeacon).toHaveBeenCalledTimes(5);
    setPractice(null);
    for (let i = 0; i < 30; i++) reportError({ kind: 'render', message: `real ${i}` });
    expect(sendBeacon).toHaveBeenCalledTimes(5 + MAX_REPORTS_PER_PAGE);
    // nor do the real ones, used up, stop practice's; its own five are per page load, not per chapter
    enter('logging');
    reportError({ kind: 'render', message: 'one more' });
    expect(sendBeacon).toHaveBeenCalledTimes(5 + MAX_REPORTS_PER_PAGE);
  });

  it('a page that has used up its reports still reports a practice crash', () => {
    setPractice(null);
    for (let i = 0; i < 30; i++) reportError({ kind: 'error', message: `real ${i}` });
    enter('basics');
    reportError({ kind: 'render', message: 'boom' });
    expect(sendBeacon).toHaveBeenCalledTimes(MAX_REPORTS_PER_PAGE + 1);
  });

  it('sends the same crash once, and once more if it happens on the real account', async () => {
    reportError({ kind: 'render', message: 'boom' });
    reportError({ kind: 'render', message: 'boom' });
    expect(sendBeacon).toHaveBeenCalledTimes(1);
    setPractice(null);
    reportError({ kind: 'render', message: 'boom' });
    reportError({ kind: 'render', message: 'boom' });
    expect(sendBeacon).toHaveBeenCalledTimes(2);
    expect(await beaconPayload(1)).toEqual({ kind: 'render', message: 'boom', path: '/dashboard' });
  });
});

describe('installGlobalErrorHandlers', () => {
  let uninstall: () => void;
  beforeEach(() => {
    uninstall = installGlobalErrorHandlers();
  });
  afterEach(() => uninstall());

  function dispatchError(init: ErrorEventInit) {
    window.dispatchEvent(new ErrorEvent('error', init));
  }

  it('reports an uncaught error with its stack', async () => {
    const err = new Error('kaboom');
    dispatchError({ message: 'Uncaught Error: kaboom', error: err });
    expect(sendBeacon).toHaveBeenCalledTimes(1);
    expect(await beaconPayload()).toMatchObject({
      kind: 'error',
      message: 'Uncaught Error: kaboom',
      stack: err.stack,
    });
  });

  it('ignores a cross-origin "Script error." with no details', () => {
    dispatchError({ message: 'Script error.' });
    expect(sendBeacon).not.toHaveBeenCalled();
  });

  it.each([
    'ResizeObserver loop completed with undelivered notifications.',
    'ResizeObserver loop limit exceeded',
  ])('ignores ResizeObserver noise: %s', (message) => {
    dispatchError({ message });
    expect(sendBeacon).not.toHaveBeenCalled();
  });

  function reject(reason: unknown) {
    const event = new Event('unhandledrejection');
    Object.defineProperty(event, 'reason', { value: reason });
    window.dispatchEvent(event);
  }

  it('reports an unhandled rejection of an Error', async () => {
    const err = new Error('nope');
    reject(err);
    expect(await beaconPayload()).toMatchObject({
      kind: 'unhandledrejection',
      message: 'nope',
      stack: err.stack,
    });
  });

  it('reports an unhandled rejection of a non-Error value', async () => {
    reject('plain string');
    expect(await beaconPayload()).toMatchObject({
      kind: 'unhandledrejection',
      message: 'plain string',
    });
  });

  it('stops listening after uninstall', () => {
    uninstall();
    // vitest rethrows an 'error' event nobody listens to, so give it a listener of our own
    const swallow = (e: Event) => e.preventDefault();
    window.addEventListener('error', swallow);
    dispatchError({ message: 'late', error: new Error('late') });
    window.removeEventListener('error', swallow);
    expect(sendBeacon).not.toHaveBeenCalled();
  });
});
