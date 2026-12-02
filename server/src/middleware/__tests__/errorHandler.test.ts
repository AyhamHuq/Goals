import { errorHandler } from '../errorHandler';
import { config } from '../../config';
import { Request, Response, NextFunction } from 'express';

function mockReqRes(): { res: Response; statusMock: jest.Mock; jsonMock: jest.Mock } {
  const jsonMock = jest.fn();
  const statusMock = jest.fn().mockReturnValue({ json: jsonMock });
  const res = { status: statusMock } as unknown as Response;
  return { res, statusMock, jsonMock };
}

const req = {} as Request;
const next = jest.fn() as unknown as NextFunction;
const originalEnv = config.nodeEnv;

describe('errorHandler middleware', () => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    config.nodeEnv = originalEnv;
    jest.restoreAllMocks();
  });

  it.each(['test', 'production', 'staging'])(
    'hides the message of a plain 500 error in %s',
    (env) => {
      config.nodeEnv = env;
      const { res, statusMock, jsonMock } = mockReqRes();
      errorHandler(new Error('invalid input syntax for type date: "x"'), req, res, next);

      expect(statusMock).toHaveBeenCalledWith(500);
      expect(jsonMock).toHaveBeenCalledWith({ error: 'Internal server error' });
    },
  );

  it('hides the message of any 5xx status outside development', () => {
    config.nodeEnv = 'production';
    const { res, statusMock, jsonMock } = mockReqRes();
    errorHandler(Object.assign(new Error('db down'), { status: 503 }), req, res, next);

    expect(statusMock).toHaveBeenCalledWith(503);
    expect(jsonMock).toHaveBeenCalledWith({ error: 'Internal server error' });
  });

  it('still shows the real message of a 5xx error in development', () => {
    config.nodeEnv = 'development';
    const { res, jsonMock } = mockReqRes();
    errorHandler(new Error('something went wrong'), req, res, next);

    expect(jsonMock).toHaveBeenCalledWith({ error: 'something went wrong' });
  });

  it('uses custom status code when present on the error and keeps 4xx messages', () => {
    config.nodeEnv = 'production';
    const { res, statusMock, jsonMock } = mockReqRes();
    const err = Object.assign(new Error('Not found'), { status: 404 });
    errorHandler(err, req, res, next);

    expect(statusMock).toHaveBeenCalledWith(404);
    expect(jsonMock).toHaveBeenCalledWith({ error: 'Not found' });
  });

  it('falls back to "Internal Server Error" when a 4xx message is empty', () => {
    const { res, jsonMock } = mockReqRes();
    errorHandler(Object.assign(new Error(''), { status: 400 }), req, res, next);

    expect(jsonMock).toHaveBeenCalledWith({ error: 'Internal Server Error' });
  });

  it('logs the full error (stack) even when the response is generic', () => {
    config.nodeEnv = 'production';
    const { res } = mockReqRes();
    const err = new Error('oops');
    errorHandler(err, req, res, next);

    expect(console.error).toHaveBeenCalledWith(err.stack);
  });
});
