import request from 'supertest';

jest.mock('../db/pool', () => ({ pool: { query: jest.fn() } }));
jest.mock('../auth/currentMember', () => ({ getCurrentMember: jest.fn() }));

import { app } from '../app';

describe('app hardening', () => {
  it('does not advertise Express', async () => {
    const res = await request(app).get('/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('trusts only private-network proxies (upstream TLS proxy and nginx)', () => {
    expect(app.get('trust proxy')).toBe('loopback, linklocal, uniquelocal');
  });
});
