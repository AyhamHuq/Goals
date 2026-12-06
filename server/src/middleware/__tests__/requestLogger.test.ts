import express, { NextFunction, Request, Response, Router } from 'express';
import request from 'supertest';
import { createLogger } from '../../logger';
import { createRequestLogger } from '../requestLogger';
import { errorHandler } from '../errorHandler';

const MEMBER_ID = '11111111-1111-4111-8111-111111111111';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

type Line = Record<string, unknown>;

/** A small app with the real request logger and error handler, logging into `lines`. */
function build() {
  const lines: Line[] = [];
  const log = createLogger({
    level: 'trace',
    destination: { write: (s: string) => lines.push(JSON.parse(s)) },
  });
  const app = express();
  app.use(createRequestLogger(log));
  // Stand-in for requireMember: sets the signed-in member when asked to
  app.use((req: Request, _res: Response, next: NextFunction) => {
    if (req.headers['x-test-member']) {
      req.member = { id: MEMBER_ID, display_name: 'Alice Example' } as unknown as Request['member'];
    }
    next();
  });
  const things = Router();
  things.get('/:id', (req, res) => {
    req.log.info({ thing: req.params.id }, 'handler line');
    res.json({ id: req.params.id });
  });
  things.get('/:id/boom', () => {
    throw new Error('db exploded');
  });
  app.use('/api/things', things);
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });
  app.get('/teapot', (_req, res) => {
    res.status(418).json({ error: 'teapot' });
  });
  app.post('/echo', express.json(), (req, res) => {
    res.json(req.body);
  });
  app.use(errorHandler);
  return { app, lines };
}

const requestLines = (lines: Line[]) =>
  lines.filter((l) => l.msg === 'request completed' || l.msg === 'request failed');

describe('request id', () => {
  it('generates a UUID when none is sent and echoes it on the response', async () => {
    const { app, lines } = build();
    const res = await request(app).get('/api/things/1');
    expect(res.headers['x-request-id']).toMatch(UUID);
    expect(requestLines(lines)[0].reqId).toBe(res.headers['x-request-id']);
  });

  it('uses a sane incoming X-Request-Id', async () => {
    const { app } = build();
    const res = await request(app).get('/api/things/1').set('X-Request-Id', 'abc-123_DEF.456');
    expect(res.headers['x-request-id']).toBe('abc-123_DEF.456');
  });

  it('accepts the 32-hex request id nginx generates', async () => {
    const { app } = build();
    const id = '0123456789abcdef0123456789abcdef';
    const res = await request(app).get('/api/things/1').set('X-Request-Id', id);
    expect(res.headers['x-request-id']).toBe(id);
  });

  it.each([
    ['too long', 'a'.repeat(129)],
    ['with spaces', 'has space'],
    ['with a log-injection payload', 'abc"}{"level":"fatal'],
    ['with a slash', 'a/b'],
  ])('replaces an incoming id that is %s', async (_label, bad) => {
    const { app } = build();
    const res = await request(app).get('/api/things/1').set('X-Request-Id', bad);
    expect(res.headers['x-request-id']).toMatch(UUID);
  });

  it('accepts exactly 128 characters', async () => {
    const { app } = build();
    const id = 'a'.repeat(128);
    const res = await request(app).get('/api/things/1').set('X-Request-Id', id);
    expect(res.headers['x-request-id']).toBe(id);
  });

  it('is on /health responses too, even though /health is not logged', async () => {
    const { app } = build();
    const res = await request(app).get('/health');
    expect(res.headers['x-request-id']).toMatch(UUID);
  });
});

describe('request log line', () => {
  it('logs method, route pattern, status, duration and request id, and nothing else', async () => {
    const { app, lines } = build();
    const res = await request(app).get('/api/things/42?token=secret&email=a@b.co');
    const [line] = requestLines(lines);
    expect(line).toMatchObject({
      level: 'info',
      msg: 'request completed',
      method: 'GET',
      route: '/api/things/:id',
      status: 200,
      reqId: res.headers['x-request-id'],
      service: 'server',
    });
    expect(typeof line.durationMs).toBe('number');
    expect(line).not.toHaveProperty('req');
    expect(line).not.toHaveProperty('res');
    expect(line).not.toHaveProperty('memberId'); // signed out
    expect(JSON.stringify(line)).not.toContain('secret');
    expect(JSON.stringify(line)).not.toContain('a@b.co');
  });

  it('logs only the member UUID, never a name or email', async () => {
    const { app, lines } = build();
    await request(app).get('/api/things/42').set('X-Test-Member', '1').set('Cookie', 'session=abc');
    const [line] = requestLines(lines);
    expect(line.memberId).toBe(MEMBER_ID);
    const text = JSON.stringify(line);
    expect(text).not.toContain('Alice');
    expect(text).not.toContain('session=abc');
  });

  it('never logs request bodies', async () => {
    const { app, lines } = build();
    await request(app).post('/echo').send({ password: 'hunter2', note: 'private note' });
    expect(JSON.stringify(lines)).not.toContain('hunter2');
    expect(JSON.stringify(lines)).not.toContain('private note');
  });

  it('never logs the raw text of a malformed JSON body (body-parser puts it on the error)', async () => {
    const { app, lines } = build();
    const res = await request(app)
      .post('/echo')
      .set('Content-Type', 'application/json')
      .send('{"password":"hunter2","note":"private note",');
    expect(res.status).toBe(400);
    const errLine = lines.find((l) => l.msg === 'request error');
    expect(errLine).toMatchObject({ level: 'warn', status: 400 });
    expect(errLine?.err).toMatchObject({
      type: 'SyntaxError',
      status: 400,
      message: expect.any(String),
      stack: expect.any(String),
    });
    expect(errLine?.err).not.toHaveProperty('body');
    expect(JSON.stringify(lines)).not.toContain('hunter2');
    expect(JSON.stringify(lines)).not.toContain('private note');
  });

  it('logs the route pattern in lower case, whatever case the mount path was typed in', async () => {
    // Express matches mount paths case-insensitively but keeps the typed text in req.baseUrl
    const { app, lines } = build();
    await request(app).get('/api/THINGS/42');
    await request(app).get('/API/tHiNgS/43');
    expect(requestLines(lines).map((l) => l.route)).toEqual(['/api/things/:id', '/api/things/:id']);
  });

  it('falls back to the path without the query string when no route matched', async () => {
    const { app, lines } = build();
    await request(app).get('/nope/123?token=secret');
    const [line] = requestLines(lines);
    expect(line.status).toBe(404);
    expect(line.route).toBe('/nope/123');
  });

  it('does not log /health', async () => {
    const { app, lines } = build();
    await request(app).get('/health');
    expect(requestLines(lines)).toHaveLength(0);
  });

  it('logs 4xx at info (a 401 from /api/me is normal)', async () => {
    const { app, lines } = build();
    await request(app).get('/teapot');
    expect(requestLines(lines)[0]).toMatchObject({ level: 'info', status: 418 });
  });

  it('logs 5xx at error and keeps the route pattern through the error handler', async () => {
    const { app, lines } = build();
    const res = await request(app).get('/api/things/7/boom');
    expect(res.status).toBe(500);
    const [line] = requestLines(lines);
    expect(line).toMatchObject({
      level: 'error',
      msg: 'request failed',
      status: 500,
      route: '/api/things/:id/boom',
    });
    expect(line).not.toHaveProperty('err'); // the stack is on the errorHandler line
  });

  it('gives handlers a req.log that carries the request id', async () => {
    const { app, lines } = build();
    const res = await request(app).get('/api/things/9');
    const handlerLine = lines.find((l) => l.msg === 'handler line');
    expect(handlerLine).toMatchObject({ thing: '9', reqId: res.headers['x-request-id'] });
  });
});

describe('error handler correlation', () => {
  it('puts the same request id on the error line, the request line, the header and the body', async () => {
    const { app, lines } = build();
    const res = await request(app).get('/api/things/7/boom');
    const id = res.headers['x-request-id'];
    expect(res.body).toEqual({ error: 'Internal server error', requestId: id });
    const errLine = lines.find((l) => l.msg === 'request error');
    expect(errLine).toMatchObject({ reqId: id, level: 'error' });
    expect((errLine?.err as { message: string }).message).toBe('db exploded');
    expect(requestLines(lines)[0].reqId).toBe(id);
  });
});
