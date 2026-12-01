import request from 'supertest';
import { app } from '../../app';

jest.mock('../../db/pool', () => ({ pool: { query: jest.fn(), connect: jest.fn() } }));
jest.mock('../../auth/currentMember', () => ({ getCurrentMember: jest.fn() }));
jest.mock('../../config', () => {
  const actual = jest.requireActual('../../config');
  return { ...actual, config: { ...actual.config, timezone: 'America/New_York' } };
});

import { pool } from '../../db/pool';
import { mockMember, mockSignedOut, ME_ID, MY_GROUP_ID } from '../../test/auth';

const mockQuery = pool.query as jest.Mock;
const EXPORT_ID = '66666666-6666-4666-8666-666666666666';

beforeEach(() => {
  mockQuery.mockReset();
  mockQuery.mockResolvedValue({ rows: [] });
});

describe('authentication and role', () => {
  const calls: Array<[string, string]> = [
    ['get', '/api/manage/exports'],
    ['post', '/api/manage/exports'],
    ['get', `/api/manage/exports/${EXPORT_ID}/download`],
  ];
  const call = (method: string, url: string) =>
    (request(app) as unknown as Record<string, (u: string) => request.Test>)[method](url);

  it.each(calls)('%s %s answers 401 when signed out', async (method, url) => {
    mockSignedOut();
    expect((await call(method, url)).status).toBe(401);
  });

  it.each(calls)('%s %s answers 403 for a plain member', async (method, url) => {
    mockMember({ role: 'member' });
    expect((await call(method, url)).status).toBe(403);
    expect(mockQuery).not.toHaveBeenCalled();
  });
});

describe('POST /api/manage/exports', () => {
  const created = {
    id: EXPORT_ID, files: ['activity', 'goals'], range_label: 'November', from_date: '2026-11-01',
    to_date: '2026-11-30', created_at: '2026-12-01T10:00:00Z', created_by_name: 'Omar',
  };

  it('records the export for the admin’s group with files in a fixed order', async () => {
    mockMember({ role: 'admin' });
    mockQuery.mockResolvedValueOnce({ rows: [created] });
    const res = await request(app)
      .post('/api/manage/exports')
      .send({ files: ['goals', 'activity', 'goals'], range: 'year' });
    expect(res.status).toBe(201);
    expect(res.body.export.id).toBe(EXPORT_ID);
    const params = mockQuery.mock.calls[0][1];
    expect(params[0]).toBe(MY_GROUP_ID);
    expect(params[1]).toBe(ME_ID);
    expect(params[2]).toEqual(['activity', 'goals']);
  });

  it.each([
    { files: [], range: 'month' },
    { files: ['activity'], range: 'forever' },
    { files: ['passwords'], range: 'month' },
    { files: ['activity'], range: 'custom' },
    { files: ['activity'], range: 'custom', from: '2026-05-01', to: '2026-04-01' },
  ])('400s for %p', async (body) => {
    mockMember({ role: 'admin' });
    expect((await request(app).post('/api/manage/exports').send(body)).status).toBe(400);
    expect(mockQuery).not.toHaveBeenCalled();
  });
});

describe('GET /api/manage/exports/:id/download', () => {
  it('404s for an export outside the group', async () => {
    mockMember({ role: 'admin' });
    expect((await request(app).get(`/api/manage/exports/${EXPORT_ID}/download`)).status).toBe(404);
  });

  it('sends a CSV as an attachment', async () => {
    mockMember({ role: 'admin' });
    mockQuery
      .mockResolvedValueOnce({ rows: [{ files: ['goals'], range_label: 'November', from_date: '2026-11-01', to_date: '2026-11-30' }] })
      .mockResolvedValueOnce({ rows: [] });
    const res = await request(app).get(`/api/manage/exports/${EXPORT_ID}/download`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.headers['content-disposition']).toBe('attachment; filename="goals.csv"');
  });
});
