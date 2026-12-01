import { describe, it, expect } from 'vitest';
import { mainAppUrl, mainHostFor } from '../adminHost';

describe('mainHostFor', () => {
  it.each([
    ['admin-goals.ayhamhuq.com', 'goals.ayhamhuq.com'],
    ['admin-staging-goals.ayhamhuq.com', 'staging-goals.ayhamhuq.com'],
    ['admin.example.com', 'example.com'],
  ])('maps the retired admin host %s to %s', (admin, main) => {
    expect(mainHostFor(admin)).toBe(main);
  });

  it.each(['goals.ayhamhuq.com', 'staging-goals.ayhamhuq.com', 'localhost', 'administrator.example.com'])(
    'leaves %s alone',
    (host) => {
      expect(mainHostFor(host)).toBeNull();
    },
  );
});

describe('mainAppUrl', () => {
  it('sends the old admin site to Manage group on the main host', () => {
    expect(mainAppUrl({ protocol: 'https:', hostname: 'admin-goals.ayhamhuq.com', port: '' })).toBe(
      'https://goals.ayhamhuq.com/members',
    );
  });

  it('keeps a port', () => {
    expect(mainAppUrl({ protocol: 'http:', hostname: 'admin.localtest.me', port: '5173' })).toBe(
      'http://localtest.me:5173/members',
    );
  });

  it('is null on the main app', () => {
    expect(mainAppUrl({ protocol: 'https:', hostname: 'goals.ayhamhuq.com', port: '' })).toBeNull();
  });
});
