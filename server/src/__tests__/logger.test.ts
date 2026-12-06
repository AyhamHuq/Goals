import { createLogger, logger, REDACT_PATHS } from '../logger';

function capture(level = 'info') {
  const lines: string[] = [];
  const log = createLogger({ level, destination: { write: (line: string) => lines.push(line) } });
  const parsed = () => lines.map((l) => JSON.parse(l) as Record<string, unknown>);
  return { log, lines, parsed };
}

describe('logger', () => {
  it('is silent under NODE_ENV=test unless LOG_LEVEL is set', () => {
    expect(process.env.NODE_ENV).toBe('test');
    expect(process.env.LOG_LEVEL).toBeUndefined();
    expect(logger.level).toBe('silent');
  });

  it('writes one JSON line with the service base and no pid/hostname', () => {
    const { log, parsed } = capture();
    log.info({ foo: 1 }, 'hello');
    const [line] = parsed();
    expect(line).toMatchObject({ msg: 'hello', foo: 1, service: 'server', env: 'test' });
    expect(line).not.toHaveProperty('pid');
    expect(line).not.toHaveProperty('hostname');
  });

  it('stamps ISO timestamps and a string level label', () => {
    const { log, parsed } = capture();
    log.info('x');
    const [line] = parsed();
    expect(new Date(line.time as string).toISOString()).toBe(line.time);
    expect(line.level).toBe('info');
  });

  it('respects the level option', () => {
    const { log, lines } = capture('warn');
    log.info('hidden');
    log.warn('shown');
    expect(lines).toHaveLength(1);
  });

  it('accepts a level in any case', () => {
    const { log, lines } = capture('WARN');
    log.info('hidden');
    log.warn('shown');
    expect(lines).toHaveLength(1);
  });

  it('logs at info and says so when the level is unknown, rather than failing to start', () => {
    const { log, parsed } = capture('verbose');
    log.debug('hidden');
    log.info('shown');
    expect(parsed()).toEqual([
      expect.objectContaining({
        level: 'warn',
        logLevel: 'verbose',
        msg: expect.stringContaining('LOG_LEVEL'),
      }),
      expect.objectContaining({ level: 'info', msg: 'shown' }),
    ]);
  });

  it('child loggers add their module to every line', () => {
    const { log, parsed } = capture();
    log.child({ module: 'push' }).info('sent');
    expect(parsed()[0]).toMatchObject({ module: 'push', msg: 'sent' });
  });

  it('serialises errors under err with a stack', () => {
    const { log, parsed } = capture();
    log.error({ err: new Error('boom') }, 'failed');
    const err = parsed()[0].err as { message: string; stack: string };
    expect(err.message).toBe('boom');
    expect(err.stack).toContain('Error: boom');
  });

  describe('redaction', () => {
    const SECRET = 'super-secret-value';

    it('redacts cookie and authorization request headers and set-cookie response headers', () => {
      const { log, lines } = capture();
      log.info({
        req: { headers: { cookie: SECRET, authorization: SECRET, accept: 'json' } },
        res: { headers: { 'set-cookie': SECRET, 'content-type': 'json' } },
      });
      expect(lines[0]).not.toContain(SECRET);
      const line = JSON.parse(lines[0]);
      expect(line.req.headers).toEqual({
        cookie: '[Redacted]',
        authorization: '[Redacted]',
        accept: 'json',
      });
      expect(line.res.headers['set-cookie']).toBe('[Redacted]');
      expect(line.res.headers['content-type']).toBe('json');
    });

    it.each(['email', 'password', 'token'])('redacts %s at the top level and nested', (key) => {
      const { log, lines } = capture();
      log.info({ [key]: SECRET, user: { [key]: SECRET }, body: { user: { [key]: SECRET } } });
      expect(lines[0]).not.toContain(SECRET);
    });

    it('redacts a web-push endpoint carried on an error', () => {
      const { log, lines } = capture();
      log.error({ err: Object.assign(new Error('gone'), { endpoint: SECRET, statusCode: 410 }) });
      expect(lines[0]).not.toContain(SECRET);
      expect(JSON.parse(lines[0]).err.statusCode).toBe(410);
    });

    it('redacts the same keys on the error object', () => {
      const { log, lines } = capture();
      log.error({ err: Object.assign(new Error('x'), { email: SECRET, token: SECRET }) });
      expect(lines[0]).not.toContain(SECRET);
    });

    it('leaves unrelated fields alone', () => {
      const { log, parsed } = capture();
      log.info({ memberId: 'abc', user: { id: 1 } });
      expect(parsed()[0]).toMatchObject({ memberId: 'abc', user: { id: 1 } });
    });

    it('exports the redaction paths for reuse', () => {
      expect(REDACT_PATHS).toEqual(
        expect.arrayContaining(['req.headers.cookie', 'email', '*.email']),
      );
    });
  });
});
