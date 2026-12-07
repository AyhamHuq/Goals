import { signUnsubscribe, unsubscribeUrl, verifyUnsubscribe } from '../unsubscribe';

const USER = '11111111-1111-4111-8111-111111111111';
const b64 = (s: string) => Buffer.from(s).toString('base64url');

describe('unsubscribe tokens', () => {
  it('round-trips a member and a category', () => {
    expect(verifyUnsubscribe(signUnsubscribe(USER, 'recap'))).toEqual({ userId: USER, category: 'recap' });
  });

  it('is url-safe', () => {
    expect(signUnsubscribe(USER, 'welcome_back')).toMatch(/^[A-Za-z0-9_.-]+$/);
  });

  it('is stable: the same member and category always get the same token', () => {
    expect(signUnsubscribe(USER, 'planning')).toBe(signUnsubscribe(USER, 'planning'));
  });

  it('rejects a changed category or member', () => {
    const [payload, sig] = signUnsubscribe(USER, 'recap').split('.');
    expect(verifyUnsubscribe(`${b64(`${USER}.planning`)}.${sig}`)).toBeNull();
    expect(verifyUnsubscribe(`${b64('22222222-2222-4222-8222-222222222222.recap')}.${sig}`)).toBeNull();
    expect(verifyUnsubscribe(`${payload}.${sig}`)).not.toBeNull();
  });

  it('rejects a tampered signature, a truncated one and junk', () => {
    const token = signUnsubscribe(USER, 'recap');
    const flipped = token.slice(0, -1) + (token.endsWith('A') ? 'B' : 'A');
    expect(verifyUnsubscribe(flipped)).toBeNull();
    expect(verifyUnsubscribe(token.slice(0, -4))).toBeNull();
    expect(verifyUnsubscribe('')).toBeNull();
    expect(verifyUnsubscribe('abc')).toBeNull();
    expect(verifyUnsubscribe('a.b.c')).toBeNull();
    expect(verifyUnsubscribe(undefined as unknown as string)).toBeNull();
  });

  it('only accepts the categories a member can switch (never group events)', () => {
    expect(() => signUnsubscribe(USER, 'group')).toThrow();
    const real = signUnsubscribe(USER, 'recap').split('.')[1];
    expect(verifyUnsubscribe(`${b64(`${USER}.group`)}.${real}`)).toBeNull();
  });
});

describe('unsubscribeUrl', () => {
  it('points at the public unsubscribe route with a token that verifies', () => {
    const url = new URL(unsubscribeUrl(USER, 'recap'), 'https://goals.test');
    expect(url.pathname).toBe('/api/notifications/unsubscribe');
    expect(verifyUnsubscribe(url.searchParams.get('token') ?? '')).toEqual({ userId: USER, category: 'recap' });
  });
});
