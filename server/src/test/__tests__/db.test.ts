import { DEFAULT_TEST_DATABASE_URL, assertTestDatabaseUrl, resolveTestDatabaseUrl } from '../db';

describe('assertTestDatabaseUrl', () => {
  it('accepts a database whose name ends in _test', () => {
    expect(() =>
      assertTestDatabaseUrl('postgres://goals:goals@localhost:5432/goals_test'),
    ).not.toThrow();
    expect(() =>
      assertTestDatabaseUrl('postgresql://u:p@db.internal/other_test?sslmode=disable'),
    ).not.toThrow();
  });

  it.each([
    'postgres://goals:goals@localhost:5432/goals',
    'postgres://goals:goals@localhost:5432/goals_sandbox',
    'postgres://goals:goals@localhost:5432/goals_test_backup',
    'postgres://goals:goals@localhost:5432/test',
    'postgres://goals:goals@localhost:5432/',
    'postgres://goals:goals@localhost:5432',
    'not a url',
    '',
  ])('refuses %j', (url) => {
    expect(() => assertTestDatabaseUrl(url)).toThrow(/_test/);
  });

  it('never echoes the password', () => {
    let message = '';
    try {
      assertTestDatabaseUrl('postgres://goals:hunter2@localhost:5432/goals');
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).not.toBe('');
    expect(message).not.toContain('hunter2');
  });
});

describe('resolveTestDatabaseUrl', () => {
  it('defaults to the local goals_test database', () => {
    expect(resolveTestDatabaseUrl({})).toBe(DEFAULT_TEST_DATABASE_URL);
    expect(DEFAULT_TEST_DATABASE_URL).toMatch(/\/goals_test$/);
  });

  it('uses TEST_DATABASE_URL when set', () => {
    expect(resolveTestDatabaseUrl({ TEST_DATABASE_URL: 'postgres://a:b@host:5432/ci_test' })).toBe(
      'postgres://a:b@host:5432/ci_test',
    );
  });

  it('ignores DATABASE_URL, so a dev database is never targeted by accident', () => {
    expect(
      resolveTestDatabaseUrl({
        DATABASE_URL: 'postgres://goals:goals@localhost:5432/goals_sandbox',
      }),
    ).toBe(DEFAULT_TEST_DATABASE_URL);
  });

  it('throws when TEST_DATABASE_URL points at a non-test database', () => {
    expect(() =>
      resolveTestDatabaseUrl({ TEST_DATABASE_URL: 'postgres://goals:goals@localhost:5432/goals' }),
    ).toThrow(/_test/);
  });
});
