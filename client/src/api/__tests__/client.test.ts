import axios from 'axios';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import apiClient, { setAuthLostHandler } from '../client';

// These tests are about the auth-lost logic; error reporting has its own file.
vi.mock('../../utils/errorReporter', () => ({ reportError: vi.fn() }));

const handler = vi.fn();
let originalAdapter: typeof apiClient.defaults.adapter;

function failWith(status: number, data: unknown = {}) {
  apiClient.defaults.adapter = async (config) => {
    throw new axios.AxiosError('failed', String(status), config, null, {
      status,
      statusText: '',
      headers: {},
      config,
      data,
    });
  };
}

beforeEach(() => {
  handler.mockReset();
  originalAdapter = apiClient.defaults.adapter;
  setAuthLostHandler(handler);
});

afterEach(() => {
  apiClient.defaults.adapter = originalAdapter;
  setAuthLostHandler(null);
});

describe('apiClient 401 interceptor', () => {
  it('reports a lost session on a 401 and still rejects the call', async () => {
    failWith(401);
    await expect(apiClient.get('/goals')).rejects.toBeTruthy();
    expect(handler).toHaveBeenCalledWith('unauthorized');
  });

  it('reports a login without a profile on 403 no_profile', async () => {
    failWith(403, { error: 'no_profile' });
    await expect(apiClient.get('/goals')).rejects.toBeTruthy();
    expect(handler).toHaveBeenCalledWith('no_profile');
  });

  it('ignores other 403s (e.g. group-admin only)', async () => {
    failWith(403, { error: 'Group admin only' });
    await expect(apiClient.get('/goals')).rejects.toBeTruthy();
    expect(handler).not.toHaveBeenCalled();
  });

  it.each(['/me', '/auth-config', '/claims/tok'])(
    'does not react to a 401 from %s (no redirect loops)',
    async (path) => {
      failWith(401);
      await expect(apiClient.get(path)).rejects.toBeTruthy();
      expect(handler).not.toHaveBeenCalled();
    },
  );

  it('does nothing for other errors or without a handler', async () => {
    failWith(500);
    await expect(apiClient.get('/goals')).rejects.toBeTruthy();
    expect(handler).not.toHaveBeenCalled();

    setAuthLostHandler(null);
    failWith(401);
    await expect(apiClient.get('/goals')).rejects.toBeTruthy();
  });
});
