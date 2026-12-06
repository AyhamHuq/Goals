import { errorHandler } from '../errorHandler';
import { config } from '../../config';
import { Request, Response, NextFunction } from 'express';

function mockReqRes(): {
  req: Request;
  res: Response;
  statusMock: jest.Mock;
  jsonMock: jest.Mock;
  logMock: { error: jest.Mock; warn: jest.Mock };
} {
  const jsonMock = jest.fn();
  const statusMock = jest.fn().mockReturnValue({ json: jsonMock });
  const res = { status: statusMock } as unknown as Response;
  const logMock = { error: jest.fn(), warn: jest.fn() };
  const req = { id: 'req-123', log: logMock } as unknown as Request;
  return { req, res, statusMock, jsonMock, logMock };
}

const next = jest.fn() as unknown as NextFunction;
const originalEnv = config.nodeEnv;

describe('errorHandler middleware', () => {
  afterEach(() => {
    config.nodeEnv = originalEnv;
    jest.restoreAllMocks();
  });

  it.each(['test', 'production', 'staging'])(
    'hides the message of a plain 500 error in %s and returns the request id',
    (env) => {
      config.nodeEnv = env;
      const { req, res, statusMock, jsonMock } = mockReqRes();
      errorHandler(new Error('invalid input syntax for type date: "x"'), req, res, next);

      expect(statusMock).toHaveBeenCalledWith(500);
      expect(jsonMock).toHaveBeenCalledWith({
        error: 'Internal server error',
        requestId: 'req-123',
      });
    },
  );

  it('hides the message of any 5xx status outside development', () => {
    config.nodeEnv = 'production';
    const { req, res, statusMock, jsonMock } = mockReqRes();
    errorHandler(Object.assign(new Error('db down'), { status: 503 }), req, res, next);

    expect(statusMock).toHaveBeenCalledWith(503);
    expect(jsonMock).toHaveBeenCalledWith({ error: 'Internal server error', requestId: 'req-123' });
  });

  it('still shows the real message of a 5xx error in development', () => {
    config.nodeEnv = 'development';
    const { req, res, jsonMock } = mockReqRes();
    errorHandler(new Error('something went wrong'), req, res, next);

    expect(jsonMock).toHaveBeenCalledWith({ error: 'something went wrong' });
  });

  it('uses custom status code when present on the error and keeps 4xx messages', () => {
    config.nodeEnv = 'production';
    const { req, res, statusMock, jsonMock } = mockReqRes();
    const err = Object.assign(new Error('Not found'), { status: 404 });
    errorHandler(err, req, res, next);

    expect(statusMock).toHaveBeenCalledWith(404);
    expect(jsonMock).toHaveBeenCalledWith({ error: 'Not found' });
  });

  it('falls back to "Internal Server Error" when a 4xx message is empty', () => {
    const { req, res, jsonMock } = mockReqRes();
    errorHandler(Object.assign(new Error(''), { status: 400 }), req, res, next);

    expect(jsonMock).toHaveBeenCalledWith({ error: 'Internal Server Error' });
  });

  it('logs the full error (stack) through req.log even when the response is generic', () => {
    config.nodeEnv = 'production';
    const { req, res, logMock } = mockReqRes();
    const err = new Error('oops');
    errorHandler(err, req, res, next);

    expect(logMock.error).toHaveBeenCalledWith(
      expect.objectContaining({ err }),
      expect.any(String),
    );
    expect(logMock.warn).not.toHaveBeenCalled();
  });

  it('logs a 4xx error as a warning, not an error', () => {
    const { req, res, logMock } = mockReqRes();
    errorHandler(Object.assign(new Error('bad'), { status: 400 }), req, res, next);

    expect(logMock.warn).toHaveBeenCalledWith(
      expect.objectContaining({ status: 400 }),
      expect.any(String),
    );
    expect(logMock.error).not.toHaveBeenCalled();
  });

  it('falls back to the root logger when the request has no req.log', () => {
    const { res, statusMock } = mockReqRes();
    expect(() => errorHandler(new Error('early'), {} as Request, res, next)).not.toThrow();
    expect(statusMock).toHaveBeenCalledWith(500);
  });
});
