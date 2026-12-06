import axios, { AxiosHeaders } from 'axios';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';

vi.mock('../../utils/errorReporter', () => ({ reportError: vi.fn() }));

import { reportError } from '../../utils/errorReporter';
import apiClient from '../client';

const mockReport = vi.mocked(reportError);
let originalAdapter: typeof apiClient.defaults.adapter;

function failWithStatus(status: number, headers: Record<string, string> = {}) {
  apiClient.defaults.adapter = async (config) => {
    throw new axios.AxiosError('failed', String(status), config, null, {
      status,
      statusText: '',
      headers: new AxiosHeaders(headers),
      config,
      data: {},
    });
  };
}

function failWithoutResponse(code = 'ERR_NETWORK') {
  apiClient.defaults.adapter = async (config) => {
    throw new axios.AxiosError('Network Error', code, config);
  };
}

beforeEach(() => {
  mockReport.mockReset();
  originalAdapter = apiClient.defaults.adapter;
});

afterEach(() => {
  apiClient.defaults.adapter = originalAdapter;
});

describe('apiClient error reporting', () => {
  it('reports a 5xx with the response request id and the request path', async () => {
    failWithStatus(500, { 'x-request-id': 'req-abc-123' });
    await expect(apiClient.get('/goals/42')).rejects.toBeTruthy();
    expect(mockReport).toHaveBeenCalledTimes(1);
    expect(mockReport).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'api',
        status: 500,
        requestId: 'req-abc-123',
        path: '/api/goals/42',
        message: expect.stringContaining('500'),
      }),
    );
  });

  it('leaves the query string out of the path and the message', async () => {
    failWithStatus(502);
    await expect(apiClient.get('/goals?token=secret&x=1')).rejects.toBeTruthy();
    const input = mockReport.mock.calls[0][0];
    expect(input.path).toBe('/api/goals');
    expect(JSON.stringify(input)).not.toContain('secret');
  });

  it('reports without a request id when the response has none', async () => {
    failWithStatus(503);
    await expect(apiClient.post('/progress', {})).rejects.toBeTruthy();
    expect(mockReport.mock.calls[0][0].requestId).toBeUndefined();
    expect(mockReport.mock.calls[0][0].message).toContain('POST');
  });

  it('reports a network error as status 0', async () => {
    failWithoutResponse();
    await expect(apiClient.get('/dashboard/personal')).rejects.toBeTruthy();
    expect(mockReport).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'api', status: 0, path: '/api/dashboard/personal' }),
    );
  });

  it.each([400, 401, 403, 404, 409, 429])('ignores a %i', async (status) => {
    failWithStatus(status);
    await expect(apiClient.get('/goals')).rejects.toBeTruthy();
    expect(mockReport).not.toHaveBeenCalled();
  });

  it('ignores a cancelled request', async () => {
    failWithoutResponse('ERR_CANCELED');
    await expect(apiClient.get('/goals')).rejects.toBeTruthy();
    expect(mockReport).not.toHaveBeenCalled();
  });

  it("does not report the reporter's own endpoint (no loops)", async () => {
    failWithStatus(500);
    await expect(apiClient.post('/client-errors', {})).rejects.toBeTruthy();
    expect(mockReport).not.toHaveBeenCalled();
  });

  it('still rejects with the original error', async () => {
    failWithStatus(500);
    await expect(apiClient.get('/goals')).rejects.toMatchObject({
      response: { status: 500 },
    });
  });

  it('does not let a failing reporter change the outcome', async () => {
    mockReport.mockImplementation(() => {
      throw new Error('reporter bug');
    });
    failWithStatus(500);
    await expect(apiClient.get('/goals')).rejects.toMatchObject({ response: { status: 500 } });
  });
});
