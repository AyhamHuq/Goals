const mockPush = jest.fn();
jest.mock('../../pushService', () => ({ sendPushNotification: (...args: unknown[]) => mockPush(...args) }));

import { deliver } from '../dispatcher';
import type { Message } from '../types';

const message: Message = {
  kind: 'test',
  channel: 'push',
  dedupeKey: 'test:2026-12-06',
  sentFor: '2026-12-06',
  title: 'Goals',
  body: 'Notifications are working on this device.',
  url: '/',
};

beforeEach(() => mockPush.mockReset());

describe('deliver', () => {
  it('sends a push message to the member', async () => {
    mockPush.mockResolvedValue({ sent: 2, failed: 0 });
    await expect(deliver('u1', message)).resolves.toEqual({ outcome: 'sent' });
    expect(mockPush).toHaveBeenCalledWith('u1', 'Goals', 'Notifications are working on this device.');
  });

  it('reports a member with no devices, and a failed send', async () => {
    mockPush.mockResolvedValueOnce({ sent: 0, failed: 0 }).mockResolvedValueOnce({ sent: 0, failed: 1 });
    await expect(deliver('u1', message)).resolves.toEqual({ outcome: 'no_target' });
    await expect(deliver('u1', message)).resolves.toEqual({ outcome: 'failed' });
  });
});
