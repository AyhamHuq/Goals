import request from 'supertest';
import { app } from '../../app';

jest.mock('../../db/pool', () => ({ pool: { query: jest.fn(), connect: jest.fn() } }));
jest.mock('../../auth/currentMember', () => ({ getCurrentMember: jest.fn() }));
jest.mock('../../services/pushService', () => ({
  sendPushNotification: jest.fn().mockResolvedValue({ sent: 0, failed: 0 }),
  sendPushPayload: jest.fn().mockResolvedValue({ sent: 0, failed: 0 }),
}));
jest.mock('../../services/challengeService', () => ({
  ...jest.requireActual('../../services/challengeService'),
  createChallenge: jest.fn(),
  getActiveChallenge: jest.fn(),
  getChallengeStandings: jest.fn(),
  getChallengeHistory: jest.fn(),
  setLeader: jest.fn(),
  pickWinner: jest.fn(),
  cancelChallenge: jest.fn(),
}));

import * as svc from '../../services/challengeService';
import { mockMember, mockNoProfile, mockSignedOut, ME_ID, MY_GROUP_ID, TEAMMATE_ID } from '../../test/auth';

const m = svc as unknown as Record<string, jest.Mock>;
const CHALLENGE_ID = '55555555-5555-4555-8555-555555555555';
const base = (over: Record<string, unknown> = {}) => ({
  id: CHALLENGE_ID, group_id: MY_GROUP_ID, status: 'active', start_date: '2026-12-01', end_date: '2026-12-14',
  leader_id: null, days_remaining: 6, total_days: 14, ...over,
});

beforeEach(() => {
  for (const name of ['createChallenge', 'getActiveChallenge', 'getChallengeStandings', 'getChallengeHistory', 'setLeader', 'pickWinner', 'cancelChallenge']) {
    m[name].mockReset();
  }
});

describe('authentication and role', () => {
  const endpoints: Array<[string, string]> = [
    ['get', '/api/manage/summary'],
    ['get', '/api/manage/challenges/current'],
    ['get', '/api/manage/challenges/history'],
    ['post', '/api/manage/challenges'],
    ['post', `/api/manage/challenges/${CHALLENGE_ID}/leader`],
    ['post', `/api/manage/challenges/${CHALLENGE_ID}/winner`],
    ['post', `/api/manage/challenges/${CHALLENGE_ID}/cancel`],
  ];
  const call = (method: string, url: string) =>
    (request(app) as unknown as Record<string, (u: string) => request.Test>)[method](url);

  it.each(endpoints)('%s %s: 401 signed out, 403 without a profile, 403 for a member', async (method, url) => {
    mockSignedOut();
    expect((await call(method, url)).status).toBe(401);
    mockNoProfile();
    expect((await call(method, url)).status).toBe(403);
    mockMember({ role: 'member' });
    expect((await call(method, url)).status).toBe(403);
    expect(Object.values(m).some((fn) => fn.mock?.calls?.length > 0)).toBe(false);
  });
});

describe('GET /api/manage/summary', () => {
  it('says whether the challenge needs the admin', async () => {
    mockMember({ role: 'admin' });
    m.getActiveChallenge.mockResolvedValue(base({ status: 'judging' }));
    const res = await request(app).get('/api/manage/summary');
    expect(res.body).toEqual({ challenge: { id: CHALLENGE_ID, status: 'judging', needs_you: true, reason: 'judging' } });
    expect(m.getActiveChallenge).toHaveBeenCalledWith(MY_GROUP_ID);
  });

  it('is null with no challenge', async () => {
    mockMember({ role: 'admin' });
    m.getActiveChallenge.mockResolvedValue(null);
    expect((await request(app).get('/api/manage/summary')).body).toEqual({ challenge: null });
  });
});

describe('GET /api/manage/challenges/current', () => {
  it('returns the challenge with its standings', async () => {
    mockMember({ role: 'admin' });
    m.getActiveChallenge.mockResolvedValue(base());
    m.getChallengeStandings.mockResolvedValue([{ user_id: 'l', display_name: 'Layla' }]);
    const res = await request(app).get('/api/manage/challenges/current');
    expect(res.body.challenge.id).toBe(CHALLENGE_ID);
    expect(res.body.standings).toHaveLength(1);
  });

  it('returns nulls when none is running', async () => {
    mockMember({ role: 'admin' });
    m.getActiveChallenge.mockResolvedValue(null);
    expect((await request(app).get('/api/manage/challenges/current')).body).toEqual({ challenge: null, standings: [] });
  });
});

describe('POST /api/manage/challenges', () => {
  it('starts one for the admin’s group and records who started it', async () => {
    mockMember({ role: 'admin' });
    m.createChallenge.mockResolvedValue({ status: 'ok', challenge: base() });
    const res = await request(app)
      .post('/api/manage/challenges')
      .send({ gift_card_name: 'Coffee', gift_card_amount: '25', duration_days: 14, group_id: 'someone-elses' });
    expect(res.status).toBe(201);
    expect(m.createChallenge).toHaveBeenCalledWith(MY_GROUP_ID, 14, 'Coffee', '25', ME_ID);
  });

  it('409s while one is already running', async () => {
    mockMember({ role: 'admin' });
    m.createChallenge.mockResolvedValue({ status: 'exists' });
    const res = await request(app).post('/api/manage/challenges').send({ gift_card_name: 'Coffee', duration_days: 7 });
    expect(res.status).toBe(409);
  });

  it.each([
    { duration_days: 7 },
    { gift_card_name: 'Coffee', duration_days: 0 },
    { gift_card_name: 'Coffee', duration_days: 400 },
    { gift_card_name: 'Coffee', duration_days: 7, gift_card_amount: '$25' },
  ])('400s for %p', async (body) => {
    mockMember({ role: 'admin' });
    expect((await request(app).post('/api/manage/challenges').send(body)).status).toBe(400);
    expect(m.createChallenge).not.toHaveBeenCalled();
  });
});

describe.each([
  ['leader', 'setLeader'],
  ['winner', 'pickWinner'],
])('POST /api/manage/challenges/:id/%s', (path, fn) => {
  const url = `/api/manage/challenges/${CHALLENGE_ID}/${path}`;

  it('passes the group and the acting admin to the service', async () => {
    mockMember({ role: 'admin' });
    m[fn].mockResolvedValue({ status: 'ok' });
    m.getActiveChallenge.mockResolvedValue(base());
    expect((await request(app).post(url).send({ user_id: TEAMMATE_ID })).status).toBe(200);
    expect(m[fn]).toHaveBeenCalledWith(MY_GROUP_ID, CHALLENGE_ID, TEAMMATE_ID, ME_ID);
  });

  it.each([
    ['not_found', 404],
    ['invalid_user', 400],
    ['bad_status', 409],
  ])('maps %s to %i', async (status, code) => {
    mockMember({ role: 'admin' });
    m[fn].mockResolvedValue({ status });
    expect((await request(app).post(url).send({ user_id: TEAMMATE_ID })).status).toBe(code);
  });

  it('400s without a user_id', async () => {
    mockMember({ role: 'admin' });
    expect((await request(app).post(url).send({})).status).toBe(400);
  });
});

describe('POST /api/manage/challenges/:id/cancel', () => {
  it('cancels within the admin’s group', async () => {
    mockMember({ role: 'admin' });
    m.cancelChallenge.mockResolvedValue({ status: 'ok' });
    expect((await request(app).post(`/api/manage/challenges/${CHALLENGE_ID}/cancel`)).status).toBe(200);
    expect(m.cancelChallenge).toHaveBeenCalledWith(MY_GROUP_ID, CHALLENGE_ID);
  });

  it('409s for a finished challenge', async () => {
    mockMember({ role: 'admin' });
    m.cancelChallenge.mockResolvedValue({ status: 'bad_status' });
    expect((await request(app).post(`/api/manage/challenges/${CHALLENGE_ID}/cancel`)).status).toBe(409);
  });
});

describe('GET /api/manage/challenges/history', () => {
  it('lists the group’s past challenges', async () => {
    mockMember({ role: 'admin' });
    m.getChallengeHistory.mockResolvedValue([{ id: 'c1', winner_name: 'Layla' }]);
    const res = await request(app).get('/api/manage/challenges/history');
    expect(res.body.challenges).toHaveLength(1);
    expect(m.getChallengeHistory).toHaveBeenCalledWith(MY_GROUP_ID);
  });
});
