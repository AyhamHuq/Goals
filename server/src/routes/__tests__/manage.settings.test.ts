import request from 'supertest';
import { app } from '../../app';

jest.mock('../../db/pool', () => ({ pool: { query: jest.fn(), connect: jest.fn() } }));
jest.mock('../../auth/currentMember', () => ({ getCurrentMember: jest.fn() }));

import { pool } from '../../db/pool';
import { mockMember, mockSignedOut, MY_GROUP_ID } from '../../test/auth';

const mockQuery = pool.query as jest.Mock;
const settings = {
  reminder_default_enabled: true,
  reminder_default_hour: 20,
  closeout_reminder_enabled: false,
  default_smart_timing: true,
  default_quiet_start: 22,
  default_quiet_end: 7,
  share_finishes_enabled: true,
  weekly_recap_enabled: true,
  closeout_hour: 21,
};

beforeEach(() => {
  mockQuery.mockReset();
  mockQuery.mockResolvedValue({ rows: [settings] });
});

describe('/api/manage/settings', () => {
  it('401s signed out and 403s for plain members', async () => {
    mockSignedOut();
    expect((await request(app).get('/api/manage/settings')).status).toBe(401);
    mockMember({ role: 'member' });
    expect((await request(app).get('/api/manage/settings')).status).toBe(403);
    expect((await request(app).patch('/api/manage/settings').send({ closeout_reminder_enabled: true })).status).toBe(403);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('GET returns the admin’s own group settings, with the close-out hour read from its column', async () => {
    mockMember({ role: 'admin' });
    mockQuery.mockResolvedValue({ rows: [{ ...settings, closeout_hour: 20 }] });
    const res = await request(app).get('/api/manage/settings');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ...settings, closeout_hour: 20 });
    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toContain('closeout_hour');
    expect(sql).toContain('default_smart_timing');
    expect(params).toEqual([MY_GROUP_ID]);
  });

  it('PATCH takes the notification defaults and group switches', async () => {
    mockMember({ role: 'admin' });
    const res = await request(app).patch('/api/manage/settings').send({
      default_smart_timing: false,
      default_quiet_start: 23,
      default_quiet_end: 6,
      share_finishes_enabled: false,
      weekly_recap_enabled: false,
    });
    expect(res.status).toBe(200);
    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toContain('default_smart_timing = $1');
    expect(sql).toContain('default_quiet_start = $2');
    expect(sql).toContain('default_quiet_end = $3');
    expect(sql).toContain('share_finishes_enabled = $4');
    expect(sql).toContain('weekly_recap_enabled = $5');
    expect(params).toEqual([false, 23, 6, false, false, MY_GROUP_ID]);
  });

  it('PATCH updates only the fields sent, on the admin’s own group', async () => {
    mockMember({ role: 'admin' });
    const res = await request(app)
      .patch('/api/manage/settings')
      .send({ closeout_reminder_enabled: true, reminder_default_hour: 7, group_id: 'someone-elses' });
    expect(res.status).toBe(200);
    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toContain('reminder_default_hour = $1');
    expect(sql).toContain('closeout_reminder_enabled = $2');
    expect(sql).not.toContain('reminder_default_enabled = $');
    expect(params).toEqual([7, true, MY_GROUP_ID]);
  });

  it.each([{}, { reminder_default_hour: 24 }, { reminder_default_hour: 7.5 }, { closeout_reminder_enabled: 'yes' }, { default_quiet_start: 24 }, { default_smart_timing: 'on' }])(
    'PATCH 400s for %p',
    async (body) => {
      mockMember({ role: 'admin' });
      const res = await request(app).patch('/api/manage/settings').send(body);
      expect(res.status).toBe(400);
      expect(mockQuery).not.toHaveBeenCalled();
    },
  );
});
