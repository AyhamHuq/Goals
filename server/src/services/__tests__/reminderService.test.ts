import { CLOSEOUT_HOUR, runHourly } from '../reminderService';

jest.mock('../../db/pool', () => ({ pool: { query: jest.fn() } }));
jest.mock('../../config', () => ({ config: { timezone: 'America/New_York' } }));
jest.mock('../challengeService', () => ({ transitionExpiredChallenges: jest.fn().mockResolvedValue(undefined) }));

import { pool } from '../../db/pool';
import { transitionExpiredChallenges } from '../challengeService';

const mockQuery = pool.query as jest.Mock;
const mockTransition = transitionExpiredChallenges as jest.Mock;

beforeEach(() => {
  mockQuery.mockReset();
  mockTransition.mockClear();
});

describe('runHourly (group clock is America/New_York)', () => {
  it('closes out ended challenges at midnight', async () => {
    await runHourly(new Date('2026-12-18T05:00:00Z')); // midnight on Dec 18
    expect(mockTransition).toHaveBeenCalledTimes(1);
  });

  it('does nothing in any other hour: the reminders now come from the planner triggers', async () => {
    await runHourly(new Date('2026-12-17T13:00:00Z')); // 8 AM
    await runHourly(new Date('2026-12-18T02:00:00Z')); // 9 PM, the old close-out hour
    expect(mockTransition).not.toHaveBeenCalled();
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('keeps CLOSEOUT_HOUR as the default close-out hour', () => {
    expect(CLOSEOUT_HOUR).toBe(21);
  });
});
