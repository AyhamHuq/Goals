import axios, { type AxiosError } from 'axios';
import { isPractice, practiceAdapter } from '../practice/practiceMode';
import { reportError } from '../utils/errorReporter';

const apiClient = axios.create({
  baseURL: '/api',
});

export type AuthLostReason = 'unauthorized' | 'no_profile';

let onAuthLost: ((reason: AuthLostReason) => void) | null = null;

/**
 * Lets the app react when the server says the session is gone (401) or has no profile
 * (403 no_profile), e.g. an expired cookie. UserProvider registers itself here.
 */
export function setAuthLostHandler(handler: ((reason: AuthLostReason) => void) | null): void {
  onAuthLost = handler;
}

// Endpoints whose 401/403 are part of their normal flow rather than a lost session.
const SKIP_PATHS = ['/me', '/auth-config', '/claims'];

/**
 * Sends server failures (5xx) and calls that got no answer at all (status 0) to the server log,
 * with the response's X-Request-Id so the report joins the server's own lines. 4xx answers are
 * the caller's to handle and are not reported. The reporter's own endpoint is never reported
 * (it does not use axios, but a loop here would be costly enough to guard against).
 */
function reportApiFailure(error: AxiosError): void {
  try {
    if (error.code === 'ERR_CANCELED') return;
    const status = error.response?.status ?? 0;
    if (status !== 0 && status < 500) return;
    // config.url is relative to baseURL and may carry a query string, which can hold a token
    const url = (error.config?.url ?? '').split(/[?#]/)[0];
    if (url === '/client-errors') return;
    const base = (error.config?.baseURL ?? '').replace(/\/$/, '');
    const method = (error.config?.method ?? 'get').toUpperCase();
    const path = `${base}${url}`;
    const requestId = error.response?.headers?.['x-request-id'];
    reportError({
      kind: 'api',
      message:
        status === 0
          ? `${method} ${path} got no response`
          : `${method} ${path} failed with ${status}`,
      status,
      path,
      requestId: typeof requestId === 'string' ? requestId : undefined,
    });
  } catch {
    // reporting must never change what the caller sees
  }
}

/**
 * In the practice family every call, known to it or not, is answered from memory and none reaches
 * the network. Synchronous, so a call belongs to the side it was made on.
 */
apiClient.interceptors.request.use(
  (config) => {
    const adapter = practiceAdapter();
    if (adapter) config.adapter = adapter;
    return config;
  },
  null,
  { synchronous: true },
);

apiClient.interceptors.response.use(
  (response) => response,
  (error: unknown) => {
    if (axios.isAxiosError(error)) reportApiFailure(error);
    // A real call that fails after practice began must not sign the practice member out
    if (axios.isAxiosError(error) && onAuthLost && !isPractice()) {
      const path = error.config?.url ?? '';
      const skip = SKIP_PATHS.some((p) => path === p || path.startsWith(`${p}/`));
      const status = error.response?.status;
      if (!skip) {
        if (status === 401) onAuthLost('unauthorized');
        else if (status === 403 && error.response?.data?.error === 'no_profile') {
          onAuthLost('no_profile');
        }
      }
    }
    return Promise.reject(error);
  },
);

export default apiClient;
