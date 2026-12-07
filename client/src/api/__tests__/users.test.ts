import { describe, it, expect, vi, beforeEach } from 'vitest';

const patch = vi.fn();
vi.mock('../client', () => ({ default: { patch: (...args: unknown[]) => patch(...args) } }));

import { touchUser } from '../users';

beforeEach(() => {
  patch.mockReset();
  patch.mockResolvedValue({ data: {} });
});

describe('touchUser', () => {
  it('sends the time zone in the body', async () => {
    await touchUser('u1', 'Europe/London');
    expect(patch).toHaveBeenCalledWith('/users/u1/touch', { timezone: 'Europe/London' });
  });

  it('sends an empty body when the browser reports no zone', async () => {
    await touchUser('u1');
    expect(patch).toHaveBeenCalledWith('/users/u1/touch', {});
  });
});
