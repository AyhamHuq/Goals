import {
  cancelChallenge,
  createChallenge,
  getActiveChallenge,
  getChallengeHistory,
  getChallengeStandings,
  needsAdmin,
  pickWinner,
  setLeader,
  transitionExpiredChallenges,
  type Challenge,
} from '../challengeService';

jest.mock('../../db/pool', () => ({ pool: { query: jest.fn() } }));
jest.mock('../notifications/dispatcher', () => ({
  ...jest.requireActual('../notifications/dispatcher'),
  deliver: jest.fn(),
}));
jest.mock('../../config', () => ({ config: { timezone: 'America/New_York' } }));
jest.mock('../progressSnapshot', () => ({
  groupGoalProgress: jest.fn().mockResolvedValue([]),
  averageByUser: jest.requireActual('../progressSnapshot').averageByUser,
}));

import { pool } from '../../db/pool';
import { deliver } from '../notifications/dispatcher';
import { groupGoalProgress } from '../progressSnapshot';
import * as clock from '../appClock';

const mockQuery = pool.query as jest.Mock;
const mockPush = deliver as jest.Mock;
const mockProgress = groupGoalProgress as jest.Mock;

const GROUP_ID = '22222222-2222-4222-8222-222222222222';
const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_ADMIN_ID = '44444444-4444-4444-8444-444444444444';
const MEMBER_ID = '33333333-3333-4333-8333-333333333333';
const CHALLENGE_ID = '55555555-5555-4555-8555-555555555555';

const challengeRow = (over: Record<string, unknown> = {}) => ({
  id: CHALLENGE_ID,
  group_id: GROUP_ID,
  start_date: '2026-12-01',
  end_date: '2026-12-14',
  status: 'active',
  winner_id: null,
  awarded_at: null,
  gift_card_name: 'Coffee',
  gift_card_amount: '25',
  leader_id: null,
  leader_name: null,
  leader_set_by_name: null,
  leader_set_at: null,
  created_at: '2026-12-01T00:00:00Z',
  ...over,
});

beforeEach(() => {
  mockQuery.mockReset();
  mockPush.mockReset();
  mockPush.mockResolvedValue({ outcome: 'sent' });
  mockProgress.mockReset();
  mockProgress.mockResolvedValue([]);
  jest.spyOn(clock, 'appToday').mockReturnValue('2026-12-08');
});
afterEach(() => jest.restoreAllMocks());

describe('createChallenge', () => {
  it('starts today on the group clock and runs for the given number of days', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [] }) // none active
      .mockResolvedValueOnce({ rows: [challengeRow({ start_date: '2026-12-08', end_date: '2026-12-21' })] })
      .mockResolvedValueOnce({ rows: [{ id: 'u1' }, { id: 'u2' }] });

    const result = await createChallenge(GROUP_ID, 14, 'Coffee', '25', ADMIN_ID);

    expect(result.status).toBe('ok');
    const insert = mockQuery.mock.calls[1];
    expect(insert[1]).toEqual([GROUP_ID, '2026-12-08', '2026-12-21', 'Coffee', '25', ADMIN_ID]);
    expect(mockPush).toHaveBeenCalledTimes(2);
    expect(mockPush).toHaveBeenCalledWith(
      'u1',
      expect.objectContaining({
        kind: 'challenge_started',
        channel: 'push',
        dedupeKey: `challenge_started:${CHALLENGE_ID}`,
        title: 'Gift card challenge started',
      }),
    );
  });

  it('refuses while another challenge is active or judging', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ id: 'x' }] });
    expect(await createChallenge(GROUP_ID, 14)).toEqual({ status: 'exists' });
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });
});

describe('getActiveChallenge', () => {
  it('returns null when nothing is running', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    expect(await getActiveChallenge(GROUP_ID)).toBeNull();
  });

  it('counts days on the group clock and includes who set the leader', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [challengeRow({ leader_id: MEMBER_ID, leader_name: 'Layla', leader_set_by_name: 'Omar', leader_set_at: '2026-12-05T10:00:00Z' })],
    });
    const c = await getActiveChallenge(GROUP_ID);
    expect(c).toMatchObject({ days_remaining: 6, total_days: 14, leader_name: 'Layla', leader_set_by_name: 'Omar' });
  });
});

describe('setLeader', () => {
  it('404s for a challenge in another group', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    expect(await setLeader(GROUP_ID, CHALLENGE_ID, MEMBER_ID, ADMIN_ID)).toEqual({ status: 'not_found' });
    expect(mockQuery.mock.calls[0][1]).toEqual([CHALLENGE_ID, GROUP_ID]);
  });

  it('only works while the challenge is active', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [challengeRow({ status: 'judging' })] });
    expect(await setLeader(GROUP_ID, CHALLENGE_ID, MEMBER_ID, ADMIN_ID)).toEqual({ status: 'bad_status' });
  });

  it('rejects someone outside the group', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [challengeRow()] }).mockResolvedValueOnce({ rows: [] });
    expect(await setLeader(GROUP_ID, CHALLENGE_ID, MEMBER_ID, ADMIN_ID)).toEqual({ status: 'invalid_user' });
  });

  it('records the leader, who picked and a change-log row in one statement', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [challengeRow()] })
      .mockResolvedValueOnce({ rows: [{ display_name: 'Layla' }] })
      .mockResolvedValueOnce({ rows: [] });
    expect(await setLeader(GROUP_ID, CHALLENGE_ID, MEMBER_ID, ADMIN_ID)).toEqual({ status: 'ok' });
    const [sql, params] = mockQuery.mock.calls[2];
    expect(sql).toContain('challenge_leader_changes');
    expect(sql).toContain('leader_set_by');
    expect(params).toEqual([CHALLENGE_ID, MEMBER_ID, 'Layla', ADMIN_ID]);
  });
});

describe('pickWinner', () => {
  it('only works once the challenge is judging', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [challengeRow({ status: 'active' })] });
    expect(await pickWinner(GROUP_ID, CHALLENGE_ID, MEMBER_ID, ADMIN_ID)).toEqual({ status: 'bad_status' });
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('awards the winner, thanks them, and tells the other admins who picked', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [challengeRow({ status: 'judging' })] })
      .mockResolvedValueOnce({ rows: [{ display_name: 'Layla' }] }) // winner in group
      .mockResolvedValueOnce({ rows: [] }) // update
      .mockResolvedValueOnce({ rows: [{ display_name: 'Omar' }] }) // actor
      .mockResolvedValueOnce({ rows: [{ id: OTHER_ADMIN_ID }] }); // other admins

    expect(await pickWinner(GROUP_ID, CHALLENGE_ID, MEMBER_ID, ADMIN_ID)).toEqual({ status: 'ok' });
    expect(mockQuery.mock.calls[2][1]).toEqual([CHALLENGE_ID, MEMBER_ID, ADMIN_ID]);
    expect(mockPush).toHaveBeenCalledWith(
      MEMBER_ID,
      expect.objectContaining({
        kind: 'challenge_winner',
        dedupeKey: `challenge_winner:${CHALLENGE_ID}`,
        title: 'You won the gift card challenge',
      }),
    );
    expect(mockPush).toHaveBeenCalledWith(
      OTHER_ADMIN_ID,
      expect.objectContaining({
        kind: 'challenge_winner',
        dedupeKey: `challenge_winner:${CHALLENGE_ID}:admin`,
        title: 'Challenge winner picked',
        url: '/members/challenges',
        body: expect.stringContaining('Omar picked Layla'),
      }),
    );
    expect(mockPush).toHaveBeenCalledTimes(2);
  });
});

describe('cancelChallenge', () => {
  it('cancels a running challenge', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [challengeRow()] }).mockResolvedValueOnce({ rows: [] });
    expect(await cancelChallenge(GROUP_ID, CHALLENGE_ID)).toEqual({ status: 'ok' });
  });

  it('refuses a completed one', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [challengeRow({ status: 'completed' })] });
    expect(await cancelChallenge(GROUP_ID, CHALLENGE_ID)).toEqual({ status: 'bad_status' });
  });

  it('refuses a malformed id without querying', async () => {
    expect(await cancelChallenge(GROUP_ID, 'nope')).toEqual({ status: 'not_found' });
    expect(mockQuery).not.toHaveBeenCalled();
  });
});

describe('transitionExpiredChallenges', () => {
  it('moves ended challenges to judging and tells that group’s admins', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: CHALLENGE_ID, group_id: GROUP_ID }] })
      .mockResolvedValueOnce({ rows: [{ id: ADMIN_ID }, { id: OTHER_ADMIN_ID }] });
    await transitionExpiredChallenges();
    expect(mockQuery.mock.calls[0][1]).toEqual(['2026-12-08']);
    expect(mockPush).toHaveBeenCalledTimes(2);
    expect(mockPush).toHaveBeenCalledWith(
      ADMIN_ID,
      expect.objectContaining({
        kind: 'challenge_judging',
        dedupeKey: `challenge_judging:${CHALLENGE_ID}`,
        title: 'The gift card challenge has ended',
        url: '/members/challenges',
      }),
    );
  });

  it('sends nothing when no challenge ended', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await transitionExpiredChallenges();
    expect(mockPush).not.toHaveBeenCalled();
  });
});

describe('getChallengeStandings', () => {
  it('ranks by days closed out, then progress, and flags the leader', async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [
          { id: 'a', display_name: 'Adam', avatar_color: '#111' },
          { id: 'l', display_name: 'Layla', avatar_color: '#222' },
        ],
      })
      .mockResolvedValueOnce({ rows: [{ user_id: 'a', n: 5 }, { user_id: 'l', n: 7 }] });
    mockProgress.mockResolvedValue([
      { goal_id: 'g1', user_id: 'l', title: 'Quran', unit: 'pages', target_value: 200, frequency_type: 'total', percentage: 80 },
    ]);
    const challenge = { ...(challengeRow({ leader_id: 'l' }) as unknown as Challenge) };

    const standings = await getChallengeStandings(challenge);

    // today is Dec 8, started Dec 1: 8 days so far
    expect(standings.map((s) => s.display_name)).toEqual(['Layla', 'Adam']);
    expect(standings[0]).toMatchObject({ days_closed: 7, days_so_far: 8, is_leader: true, progress: 80 });
    expect(standings[0].goals).toHaveLength(1);
    expect(standings[1]).toMatchObject({ days_closed: 5, is_leader: false, progress: 0 });
    expect(mockProgress).toHaveBeenCalledWith(GROUP_ID, '2026-12', '2026-12-08');
  });
});

describe('getChallengeHistory', () => {
  it('lists finished challenges with winner and player count', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{ id: 'c1', start_date: '2026-11-03', end_date: '2026-11-23', status: 'completed', gift_card_name: 'Coffee', gift_card_amount: '25', winner_id: 'l', winner_name: 'Layla', players: 6, awarded_at: '2026-11-24T10:00:00Z' }],
    });
    const [item] = await getChallengeHistory(GROUP_ID);
    expect(item).toMatchObject({ start_date: '2026-11-03', winner_name: 'Layla', players: 6 });
    expect(mockQuery.mock.calls[0][1]).toEqual([GROUP_ID]);
  });
});

describe('needsAdmin', () => {
  const c = (over: Record<string, unknown>) => challengeRow(over) as unknown as Challenge;
  it('is null with no challenge', () => expect(needsAdmin(null, '2026-12-08')).toBeNull());
  it('judging needs a winner', () => expect(needsAdmin(c({ status: 'judging' }), '2026-12-08')).toBe('judging'));
  it('an active one with no leader after 3 days needs a leader', () => {
    expect(needsAdmin(c({ start_date: '2026-12-05' }), '2026-12-08')).toBe('no_leader');
    expect(needsAdmin(c({ start_date: '2026-12-06' }), '2026-12-08')).toBeNull();
  });
  it('an active one with a leader is fine', () => {
    expect(needsAdmin(c({ start_date: '2026-12-01', leader_id: 'l' }), '2026-12-08')).toBeNull();
  });
});
