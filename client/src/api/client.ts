import axios from 'axios';

const apiClient = axios.create({
  baseURL: '/api',
});

export type AuthLostReason = 'unauthorized' | 'no_profile';

let onAuthLost: ((reason: AuthLostReason) => void) | null = null;

/**
 * Lets the app react when the server says the session is gone (401) or has no profile
 * (403 no_profile), e.g. an expired cookie. UserProvider registers itself here; the admin
 * app never does, so its own 401s (wrong PIN) are left to its own screens.
 */
export function setAuthLostHandler(handler: ((reason: AuthLostReason) => void) | null): void {
  onAuthLost = handler;
}

// Endpoints whose 401/403 are part of their normal flow rather than a lost session.
const SKIP_PATHS = ['/me', '/auth-config', '/claims', '/admin'];

apiClient.interceptors.response.use(
  (response) => response,
  (error: unknown) => {
    if (axios.isAxiosError(error) && onAuthLost) {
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
