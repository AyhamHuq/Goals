jest.mock('../../db/pool', () => ({ pool: { query: jest.fn() } }));
jest.mock('../../config', () => ({
  config: { vapidPublicKey: 'pub', vapidPrivateKey: 'priv', vapidEmail: 'mailto:a@example.com' },
}));
jest.mock('web-push', () => ({
  __esModule: true,
  default: { setVapidDetails: jest.fn(), sendNotification: jest.fn() },
}));

import webpush from 'web-push';
import { pool } from '../../db/pool';
import { isAllowedPushEndpoint, sendPushNotification } from '../pushService';

const mockQuery = pool.query as jest.Mock;
const mockSend = webpush.sendNotification as jest.Mock;

describe('isAllowedPushEndpoint', () => {
  it.each([
    'https://fcm.googleapis.com/fcm/send/abc',
    'https://android.googleapis.com/gcm/send/abc',
    'https://updates.push.services.mozilla.com/wpush/v2/abc',
    'https://push.services.mozilla.com/wpush/v2/abc',
    'https://db5p.notify.windows.com/?token=abc',
    'https://web.push.apple.com/abc',
    'https://FCM.GoogleAPIs.com/fcm/send/abc',
    'https://fcm.googleapis.com:443/fcm/send/abc',
  ])('allows %s', (url) => {
    expect(isAllowedPushEndpoint(url)).toBe(true);
  });

  it.each([
    'http://fcm.googleapis.com/fcm/send/abc', // not https
    'https://evilfcm.googleapis.com.attacker.com/x', // suffix is not on a hostname boundary
    'https://attacker.com/fcm.googleapis.com',
    'https://fcm.googleapis.com.attacker.com/x',
    'https://notfcm.googleapis.com/x', // a different host that merely ends in "fcm"
    'https://xnotify.windows.com/x',
    'https://user:pass@attacker.com@fcm.googleapis.com.evil.com/x',
    'https://169.254.169.254/latest/meta-data',
    'https://localhost/x',
    'https://push.example.com/abc',
    'ftp://fcm.googleapis.com/x',
    'not a url',
    '',
  ])('rejects %s', (url) => {
    expect(isAllowedPushEndpoint(url)).toBe(false);
  });
});

describe('sendPushNotification', () => {
  beforeEach(() => {
    mockQuery.mockReset();
    mockSend.mockReset();
  });

  it('never POSTs to a stored endpoint that is not on the allowlist, and deletes it', async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [
          { id: 's1', endpoint: 'https://169.254.169.254/x', p256dh: 'p', auth: 'a' },
          { id: 's2', endpoint: 'https://fcm.googleapis.com/fcm/send/ok', p256dh: 'p', auth: 'a' },
        ],
      })
      .mockResolvedValue({ rows: [] });
    mockSend.mockResolvedValue(undefined);

    const result = await sendPushNotification('u1', 'Hi', 'there');

    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(mockSend.mock.calls[0][0].endpoint).toBe('https://fcm.googleapis.com/fcm/send/ok');
    expect(mockQuery).toHaveBeenCalledWith('DELETE FROM push_subscriptions WHERE id = $1', ['s1']);
    expect(result).toEqual({ sent: 1, failed: 1 });
  });
});
