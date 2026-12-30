import { pool } from '../../../db/pool';
import { appToday } from '../../appClock';
import { compose } from '../composer';
import { familyFinishes as finishersOn, goalFacts, pickFocusGoal } from '../facts';
import type { Message, Trigger } from '../types';

/** The evening batch hour on the member's own clock. */
export const FAMILY_FINISHES_HOUR = 19;

/**
 * "Layla and Adam finished today": one push per member per day at 19:00 their time, only when the
 * group's `share_finishes_enabled` switch is on and someone else finished a goal today. Only ever
 * says who finished, never who has not. The member's `family` category switch (and the daily
 * limit) are checked by deliver().
 *
 * The planner runs every 15 minutes, so this is built up to four times in the 19:00 hour; the
 * dedupe key makes it send once. "Finished today" is on the group clock, like every goal month.
 */
export const familyFinishes: Trigger = {
  name: 'family_finishes',
  due: (user) => user.localHour === FAMILY_FINISHES_HOUR,
  build: async (user, now) => {
    const { rows } = await pool.query<{ share_finishes_enabled: boolean }>(
      'SELECT share_finishes_enabled FROM groups WHERE id = $1',
      [user.groupId],
    );
    if (!rows[0]?.share_finishes_enabled) return [];

    const today = appToday(now);
    const finishers = await finishersOn(user.groupId, today, user.id);
    if (finishers.length === 0) return [];

    const ownGoal = pickFocusGoal(await goalFacts(user.id, today, { memberDay: user.localDate }));
    const message: Message = {
      kind: 'family_finishes',
      channel: 'push',
      dedupeKey: `family_finishes:${user.localDate}`,
      sentFor: user.localDate,
      ...compose('family_finishes', { finishers: finishers.map((f) => f.displayName), ownGoal }),
    };
    return [message];
  },
};
