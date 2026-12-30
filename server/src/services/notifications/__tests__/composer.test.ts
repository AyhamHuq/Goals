/*
 * Pins the exact words of every composed notification. If you change the copy on purpose, change
 * it here too: this file is the voice guide. Tone rules: permission, never guilt; no missed-day
 * counts; never compare people to family members; firm about the goal, never about the person.
 */
import {
  amountText,
  compose,
  fmt,
  joinNames,
  quickLogFor,
  smallestLogFor,
  unitFor,
  type ComposableKind,
  type ComposerInputs,
} from '../composer';
import { KIND_CATEGORY } from '../categories';
import type { GoalFacts } from '../types';

function goal(overrides: Partial<GoalFacts> = {}): GoalFacts {
  return {
    goalId: 'g1',
    title: 'Read 300 pages',
    categoryName: 'Reading',
    unit: 'pages',
    frequencyType: 'total',
    goalType: 'accumulation',
    target: 300,
    done: 150,
    percentage: 50,
    paceDelta: -11.2,
    neededToday: 12,
    daysLeft: 13,
    requiredPerDay: 11.5,
    ...overrides,
  };
}

const running = (o: Partial<GoalFacts> = {}) =>
  goal({
    goalId: 'g2',
    title: 'Run 100 miles',
    categoryName: 'Running',
    unit: 'miles',
    target: 100,
    done: 80,
    percentage: 80,
    paceDelta: 4,
    neededToday: 0,
    daysLeft: 9,
    requiredPerDay: 2.2,
    ...o,
  });

const weight = (o: Partial<GoalFacts> = {}) =>
  goal({
    goalId: 'g3',
    title: 'Get from 192 to 185 lbs',
    categoryName: 'Weight',
    unit: 'lbs',
    goalType: 'measurement',
    target: 185,
    done: 188.4,
    percentage: 51.4,
    paceDelta: -0.4,
    neededToday: 0.4,
    requiredPerDay: undefined,
    ...o,
  });

const SNOOZE = { action: 'snooze', title: 'Remind me at 9' };

describe('number and unit formatting', () => {
  it('prints whole numbers when whole and one decimal otherwise', () => {
    expect(fmt(12)).toBe('12');
    expect(fmt(12.04)).toBe('12');
    expect(fmt(2.25)).toBe('2.3');
    expect(fmt(0.4)).toBe('0.4');
    expect(fmt(0.04)).toBe('0');
  });

  it('agrees the unit with the number', () => {
    expect(amountText(1, 'pages')).toBe('1 page');
    expect(amountText(12, 'pages')).toBe('12 pages');
    expect(amountText(0.5, 'minutes')).toBe('0.5 minutes');
    expect(amountText(1, 'minutes')).toBe('1 minute');
    expect(amountText(12, 'page')).toBe('12 pages');
    expect(amountText(1, 'page')).toBe('1 page');
    expect(amountText(1, 'calories')).toBe('1 calorie');
    expect(amountText(2, 'glass')).toBe('2 glasses');
    expect(amountText(20, 'push-up')).toBe('20 push-ups');
  });

  it('leaves abbreviations and invariant units alone', () => {
    expect(unitFor(1, 'lbs')).toBe('lbs');
    expect(unitFor(3, 'juz')).toBe('juz');
    expect(unitFor(1, 'km')).toBe('km');
    expect(unitFor(2, 'kg')).toBe('kg');
    expect(unitFor(2, 'x2 (reps)')).toBe('x2 (reps)');
  });

  it('joins names', () => {
    expect(joinNames(['Layla'])).toBe('Layla');
    expect(joinNames(['Layla', 'Adam'])).toBe('Layla and Adam');
    expect(joinNames(['Layla', 'Adam', 'Sam'])).toBe('Layla, Adam and Sam');
    expect(joinNames(['Layla', 'Adam', 'Sam', 'Noor', 'Ali'])).toBe('Layla, Adam and 3 others');
  });
});

describe('pace_checkin', () => {
  const input = (g: GoalFacts, localHour = 19) => ({ goal: g, localDate: '2026-12-17', localHour });

  it('names the goal, the amount and what it changes', () => {
    expect(compose('pace_checkin', input(goal()))).toEqual({
      title: 'Reading: 12 pages keeps you on pace',
      body: "You're 11.2 pages behind for December, and tonight's 12 squares it.",
      url: '/?log=g1&amount=12',
      tag: 'pace',
      actions: [{ action: 'log', title: 'Log 12 pages' }, SNOOZE],
    });
  });

  it('does not repeat itself when the gap is exactly the amount', () => {
    const c = compose('pace_checkin', input(goal({ paceDelta: -12, neededToday: 12 })));
    expect(c.body).toBe("You're 12 pages behind for December. Logging 12 tonight puts you back on pace.");
  });

  it('says "today" before the evening', () => {
    const c = compose('pace_checkin', input(goal({ paceDelta: -12, neededToday: 12 }), 9));
    expect(c.body).toBe("You're 12 pages behind for December. Logging 12 today puts you back on pace.");
    const d = compose('pace_checkin', input(goal(), 9));
    expect(d.body).toBe("You're 11.2 pages behind for December, and today's 12 squares it.");
  });

  it('drops the snooze from 8 PM, when it would land in quiet hours', () => {
    expect(compose('pace_checkin', input(goal(), 20)).actions).toEqual([{ action: 'log', title: 'Log 12 pages' }]);
  });

  it('honours the snooze hour', () => {
    const c = compose('pace_checkin', { ...input(goal(), 14), snoozeHour: 18 });
    expect(c.actions?.[1]).toEqual({ action: 'snooze', title: 'Remind me at 6' });
  });

  it('uses the singular for one', () => {
    const c = compose('pace_checkin', input(goal({ paceDelta: -0.4, neededToday: 1 })));
    expect(c.title).toBe('Reading: 1 page keeps you on pace');
    expect(c.actions?.[0].title).toBe('Log 1 page');
  });

  it('offers a day of pace when the goal is ahead', () => {
    expect(compose('pace_checkin', input(goal({ paceDelta: 3, neededToday: 0, requiredPerDay: 9.4 })))).toEqual({
      title: 'Reading: 10 pages keeps you on pace',
      body: "You're 3 pages ahead for December. Keep it going?",
      url: '/?log=g1&amount=10',
      tag: 'pace',
      actions: [{ action: 'log', title: 'Log 10 pages' }, SNOOZE],
    });
  });

  it('is calm when exactly on pace', () => {
    const c = compose('pace_checkin', input(goal({ paceDelta: 0, neededToday: 0, requiredPerDay: 9.4 })));
    expect(c.body).toBe("You're right on pace for December.");
  });

  it('says so when the goal is already done', () => {
    const c = compose('pace_checkin', input(goal({ paceDelta: 40, neededToday: 0, requiredPerDay: 0 })));
    expect(c).toMatchObject({ title: 'Reading is done for December', body: 'Nicely done.', url: '/' });
  });

  it('keeps a daily goal about today, not about being behind', () => {
    const daily = goal({
      goalId: 'g4',
      title: 'Pray on time',
      categoryName: 'Prayer',
      unit: 'minutes',
      frequencyType: 'daily',
      target: 30,
      paceDelta: -30,
      neededToday: 30,
    });
    expect(compose('pace_checkin', input(daily))).toMatchObject({
      title: 'Prayer: 30 minutes keeps you on pace',
      body: "Tonight's 30 minutes keeps December on track.",
      url: '/?log=g4&amount=30',
    });
  });

  it('names only the days before today as behind for a daily goal', () => {
    const daily = goal({ unit: 'minutes', frequencyType: 'daily', target: 30, paceDelta: -75, neededToday: 75 });
    expect(compose('pace_checkin', input(daily)).body).toBe(
      "You're 45 minutes behind for December. Tonight's 75 squares it.",
    );
  });

  it('asks for a reading, not an amount, on a measurement goal', () => {
    expect(compose('pace_checkin', input(weight()))).toEqual({
      title: 'Weight: 0.4 lbs off pace',
      body: "Log tonight's reading and you'll see where you stand for December.",
      url: '/?log=g3',
      tag: 'pace',
      actions: [{ action: 'log', title: 'Log a reading' }, SNOOZE],
    });
  });

  it('falls back to the goal title without a category', () => {
    expect(compose('pace_checkin', input(goal({ categoryName: null }))).title).toBe(
      'Read 300 pages: 12 pages keeps you on pace',
    );
  });

  it('never counts missed days or mentions family', () => {
    const c = compose('pace_checkin', input(goal()));
    expect(`${c.title} ${c.body}`).not.toMatch(/missed|days? ago|everyone|family|last one/i);
  });
});

describe('streak_at_risk', () => {
  it('names the streak and offers the quickest log', () => {
    expect(
      compose('streak_at_risk', { streak: 14, quick: { goalId: 'g5', label: 'Push-ups', amount: 20, unit: 'reps' } }),
    ).toEqual({
      title: 'Your 14-day streak closes at midnight',
      body: 'One log of anything keeps it. Push-ups is the quickest: 20 reps to go today.',
      url: '/?log=g5&amount=20',
      tag: 'streak',
      actions: [{ action: 'log', title: 'Log 20 reps' }],
    });
  });

  it('is short without a suggestion', () => {
    expect(compose('streak_at_risk', { streak: 3 })).toEqual({
      title: 'Your 3-day streak closes at midnight',
      body: 'One log of anything keeps it.',
      url: '/',
      tag: 'streak',
    });
  });

  it('does not say "1-day streak"', () => {
    expect(compose('streak_at_risk', { streak: 1 }).title).toBe('Your streak closes at midnight');
  });
});

describe('milestone', () => {
  it('50%: halfway, what is left and the pace to finish', () => {
    expect(compose('milestone', { goal: running({ done: 50, daysLeft: 15 }), threshold: 50 })).toEqual({
      title: 'Halfway on Running: 50 of 100 miles',
      body: '50 miles left with 15 days to go. That is 3.3 a day.',
      url: '/',
    });
  });

  it('80%: the canvas copy', () => {
    expect(compose('milestone', { goal: running(), threshold: 80 })).toEqual({
      title: '80 of 100 miles. Running, nicely done',
      body: '20 miles left with 9 days to go. That is 2.2 a day.',
      url: '/',
    });
  });

  it('100%: done, with days to spare', () => {
    expect(compose('milestone', { goal: running({ done: 100 }), threshold: 100 })).toMatchObject({
      title: '100 of 100 miles. Running is done',
      body: 'Done with 9 days to spare. Nicely done.',
    });
  });

  it('100% on the last day and 80% with one day or none left', () => {
    expect(compose('milestone', { goal: running({ done: 100, daysLeft: 0 }), threshold: 100 }).body).toBe(
      'Done on the last day. Nicely done.',
    );
    expect(compose('milestone', { goal: running({ daysLeft: 1 }), threshold: 80 }).body).toBe(
      '20 miles left with 1 day to go. That is 20 a day.',
    );
    expect(compose('milestone', { goal: running({ daysLeft: 0 }), threshold: 80 }).body).toBe(
      "20 miles left, and today is the last day.",
    );
  });

  it('reads a measurement goal as a share of the way', () => {
    expect(compose('milestone', { goal: weight({ done: 188.5 }), threshold: 50 })).toMatchObject({
      title: 'Weight: 50% of the way to 185 lbs',
      body: '3.5 lbs to go with 13 days left.',
    });
    expect(compose('milestone', { goal: weight({ done: 185 }), threshold: 100 })).toMatchObject({
      title: 'Weight: you reached 185 lbs',
      body: 'Nicely done.',
    });
  });
});

describe('finished_early', () => {
  it('offers a stretch goal that fits the pace (canvas copy)', () => {
    expect(
      compose('finished_early', { goal: running({ done: 100 }), localDate: '2026-12-22', stretchAmount: 20 }),
    ).toEqual({
      title: 'Running done with 9 days to spare',
      body: 'Nicely done. Want a stretch goal for the rest of December? 20 more miles fits your pace.',
      url: '/',
      actions: [{ action: 'open', title: 'Add a stretch goal' }],
    });
  });

  it('works out a stretch from the pace so far', () => {
    // 100 miles in 22 days, 9 days left: about 41 more, rounded to 40
    const c = compose('finished_early', { goal: running({ done: 100 }), localDate: '2026-12-22' });
    expect(c.body).toBe('Nicely done. Want a stretch goal for the rest of December? 40 more miles fits your pace.');
  });

  it('asks about a new target for a measurement goal', () => {
    expect(compose('finished_early', { goal: weight({ done: 185 }), localDate: '2026-12-22' }).body).toBe(
      'Nicely done. Want a new target for the rest of December?',
    );
  });

  it('just congratulates on the last day', () => {
    expect(compose('finished_early', { goal: running({ done: 100, daysLeft: 0 }), localDate: '2026-12-31' })).toEqual({
      title: 'Running is done',
      body: 'Nicely done.',
      url: '/',
    });
  });

  it('uses the singular for one day to spare', () => {
    expect(compose('finished_early', { goal: running({ done: 100, daysLeft: 1 }), localDate: '2026-12-30', stretchAmount: 5 }).title).toBe(
      'Running done with 1 day to spare',
    );
  });
});

describe('family_finishes', () => {
  it('names who finished and gently points at the recipient\'s own goal', () => {
    expect(
      compose('family_finishes', { finishers: ['Layla', 'Adam'], ownGoal: { title: 'Read the Quran', categoryName: 'Quran' } }),
    ).toEqual({
      title: 'Layla and Adam finished today',
      body: "Your Quran goal is up next, whenever you're ready.",
      url: '/',
      tag: 'family',
    });
  });

  it('works for one finisher and for no goal of their own', () => {
    expect(compose('family_finishes', { finishers: ['Layla'] })).toMatchObject({
      title: 'Layla finished today',
      body: 'A good day for the family.',
    });
  });

  it('never says who has not finished', () => {
    const c = compose('family_finishes', { finishers: ['Layla', 'Adam', 'Sam'], ownGoal: { title: 'Run', categoryName: null } });
    expect(c.title).toBe('Layla, Adam and Sam finished today');
    expect(`${c.title} ${c.body}`).not.toMatch(/\bnot\b|haven't|yet|only|of \d/i);
  });
});

describe('lapse_d3', () => {
  it('gives permission and the smallest way back', () => {
    expect(
      compose('lapse_d3', { localDate: '2026-12-12', quick: { goalId: 'g1', amount: 5, unit: 'pages' } }),
    ).toEqual({
      title: 'Pick up where you left off',
      body: "No catching up needed. Log one thing and we'll redo the plan for the rest of December.",
      url: '/?log=g1&amount=5',
      tag: 'welcome_back',
      actions: [{ action: 'log', title: 'Log 5 pages' }],
    });
  });

  it('works without a suggestion and never counts the quiet days', () => {
    const c = compose('lapse_d3', { localDate: '2026-12-12' });
    expect(c).toEqual({
      title: 'Pick up where you left off',
      body: "No catching up needed. Log one thing and we'll redo the plan for the rest of December.",
      url: '/',
      tag: 'welcome_back',
    });
    expect(`${c.title} ${c.body}`).not.toMatch(/\b\d+ days?\b|missed|quiet/i);
  });
});

describe('planning_joined', () => {
  it('says what the family picked, never who has not set goals', () => {
    expect(
      compose('planning_joined', { localDate: '2026-12-01', peers: ['Layla', 'Adam'], picked: ['reading', 'running'] }),
    ).toEqual({
      title: 'What do you want to do in December?',
      body: 'Layla and Adam picked reading and running. Set your first goal in under a minute.',
      url: '/',
    });
  });

  it('is plain when nobody has set goals yet', () => {
    expect(compose('planning_joined', { localDate: '2026-12-01' }).body).toBe('Set your first goal in under a minute.');
  });

  it('has a lighter second try on day 3', () => {
    expect(compose('planning_joined', { localDate: '2026-12-03', step: 3 })).toEqual({
      title: "Ready to set December's goals?",
      body: 'It takes under a minute, and you can change them any time.',
      url: '/',
    });
  });
});

describe('planning_month_end', () => {
  it('names the weekday, how the goals stand and the one-tap carry over', () => {
    expect(compose('planning_month_end', { localDate: '2026-11-27', goalsOnTrack: 2, goalsTotal: 3 })).toEqual({
      title: 'November wraps up Monday',
      body: "You're on track for 2 of 3 goals. Plan December when you're ready: last month's goals carry over in one tap.",
      url: '/',
    });
  });

  it('handles all on track, one goal, none and no goals', () => {
    const body = (onTrack: number, total: number) =>
      compose('planning_month_end', { localDate: '2026-11-27', goalsOnTrack: onTrack, goalsTotal: total }).body;
    const tail = "Plan December when you're ready: last month's goals carry over in one tap.";
    expect(body(3, 3)).toBe(`All 3 goals are on track. ${tail}`);
    expect(body(1, 1)).toBe(`Your goal is on track. ${tail}`);
    expect(body(0, 3)).toBe(tail);
    expect(body(0, 0)).toBe(tail);
  });

  it('says tomorrow and today, and rolls the year over', () => {
    expect(compose('planning_month_end', { localDate: '2026-11-29', goalsOnTrack: 0, goalsTotal: 0 }).title).toBe('November wraps up tomorrow');
    expect(compose('planning_month_end', { localDate: '2026-11-30', goalsOnTrack: 0, goalsTotal: 0 }).title).toBe('November wraps up today');
    expect(compose('planning_month_end', { localDate: '2026-12-28', goalsOnTrack: 0, goalsTotal: 0 }).body).toContain('Plan January');
  });
});

describe('planning_no_goals', () => {
  it("names last month's goals so one tap is enough", () => {
    expect(
      compose('planning_no_goals', {
        localDate: '2026-12-03',
        lastMonthGoals: [
          { label: 'Reading', target: 300, unit: 'pages' },
          { label: 'Running', target: 100, unit: 'miles' },
        ],
      }),
    ).toEqual({
      title: 'December has no goals yet',
      body: 'Same as November? Reading 300 pages, Running 100 miles. Tap to keep them.',
      url: '/',
    });
  });

  it('writes daily and weekly goals as rates and caps the list', () => {
    const goals = [
      { label: 'Prayer', target: 30, unit: 'minutes', frequencyType: 'daily' as const },
      { label: 'Gym', target: 3, unit: 'sessions', frequencyType: 'weekly' as const },
      { label: 'Reading', target: 300, unit: 'pages' },
      { label: 'Running', target: 100, unit: 'miles' },
      { label: 'Study', target: 20, unit: 'hours' },
    ];
    expect(compose('planning_no_goals', { localDate: '2026-12-03', lastMonthGoals: goals }).body).toBe(
      'Same as November? Prayer 30 minutes a day, Gym 3 sessions a week, Reading 300 pages and 2 more. Tap to keep them.',
    );
  });

  it('has something to say without last month', () => {
    expect(compose('planning_no_goals', { localDate: '2027-01-03', lastMonthGoals: [] })).toMatchObject({
      title: 'January has no goals yet',
      body: 'Set your first goal in under a minute.',
    });
  });
});

describe('event kinds (copy from the old call sites, in the voice)', () => {
  it('like', () => {
    expect(compose('like', { likerName: 'Layla', goalTitle: 'Read 300 pages' })).toEqual({
      title: 'Layla liked your progress',
      body: 'Your Read 300 pages is getting noticed. Keep it going.',
      url: '/',
    });
  });

  it('nudge', () => {
    expect(compose('nudge', { adminName: 'Ayham' })).toEqual({
      title: 'Ayham is cheering you on',
      body: 'One small log today is plenty.',
      url: '/',
    });
    expect(compose('nudge', {}).title).toBe('Your group admin is cheering you on');
  });

  it('join_request', () => {
    expect(compose('join_request', { requesterName: 'Sam', groupName: 'The Huqs' })).toEqual({
      title: 'New join request',
      body: 'Sam would like to join The Huqs.',
      url: '/members',
    });
  });

  it('goal_type_proposal', () => {
    expect(compose('goal_type_proposal', { what: 'type', proposerName: 'Sam', typeName: 'Chess' })).toEqual({
      title: 'New goal type request',
      body: 'Sam suggested Chess.',
      url: '/members/types',
    });
    expect(compose('goal_type_proposal', { what: 'unit', proposerName: 'Sam', typeName: 'Reading', unitName: 'chapters' })).toEqual({
      title: 'New unit request',
      body: 'Sam wants to track Reading in chapters.',
      url: '/members/types',
    });
  });

  it('goal_type_decision', () => {
    expect(compose('goal_type_decision', { what: 'type', approved: true, typeName: 'Chess' })).toEqual({
      title: 'Goal type approved',
      body: 'Chess was approved. You can set a goal with it now.',
      url: '/',
    });
    expect(compose('goal_type_decision', { what: 'type', approved: false, typeName: 'Chess', note: 'Too close to Games' })).toEqual({
      title: 'Goal type not approved',
      body: "Chess wasn't approved: Too close to Games",
      url: '/',
    });
    expect(compose('goal_type_decision', { what: 'unit', approved: true, typeName: 'Reading', unitName: 'chapters' })).toMatchObject({
      title: 'Unit approved',
      body: 'chapters was approved on Reading. You can log in it now.',
    });
    expect(compose('goal_type_decision', { what: 'unit', approved: false, typeName: 'Reading', unitName: 'chapters' })).toMatchObject({
      title: 'Unit not approved',
      body: "chapters wasn't approved on Reading.",
    });
  });

  it('challenge_started', () => {
    expect(compose('challenge_started', { durationDays: 14, giftCardName: 'Amazon', giftCardAmount: '25' })).toEqual({
      title: 'Gift card challenge started',
      body: 'Log every day for the next 14 days for a chance to win a $25 Amazon gift card.',
      url: '/',
    });
    expect(compose('challenge_started', { durationDays: 1 }).body).toBe(
      'Log every day for the next 1 day for a chance to win a gift card.',
    );
  });

  it('challenge_winner', () => {
    expect(compose('challenge_winner', { audience: 'winner' })).toEqual({
      title: 'You won the gift card challenge',
      body: 'Your gift card is on its way.',
      url: '/',
    });
    expect(compose('challenge_winner', { audience: 'admin', adminName: 'Ayham', winnerName: 'Layla' })).toEqual({
      title: 'Challenge winner picked',
      body: "Ayham picked Layla as the winner. Don't forget to send the gift card.",
      url: '/members/challenges',
    });
  });

  it('challenge_judging', () => {
    expect(compose('challenge_judging', {})).toEqual({
      title: 'The gift card challenge has ended',
      body: 'Review the standings and pick a winner.',
      url: '/members/challenges',
    });
  });

  it('test', () => {
    expect(compose('test', {})).toEqual({
      title: 'Notifications are on',
      body: 'This is a test. When a check-in is useful, it will look like this.',
      url: '/',
    });
  });
});

describe('suggested logs', () => {
  it('quickLogFor asks for what puts the goal back on pace, else a day of pace', () => {
    expect(quickLogFor(goal())).toEqual({ goalId: 'g1', amount: 12, unit: 'pages' });
    expect(quickLogFor(goal({ neededToday: 0, requiredPerDay: 9.4 }))).toEqual({ goalId: 'g1', amount: 10, unit: 'pages' });
    expect(quickLogFor(goal({ neededToday: 0, requiredPerDay: 0 }))).toBeNull();
    expect(quickLogFor(weight())).toBeNull();
  });

  it('smallestLogFor is about half a day of pace', () => {
    expect(smallestLogFor(goal({ requiredPerDay: 10 }))).toEqual({ goalId: 'g1', amount: 5, unit: 'pages' });
    expect(smallestLogFor(goal({ requiredPerDay: 0, neededToday: 0 }))).toBeNull();
    expect(smallestLogFor(weight())).toBeNull();
  });
});

describe('every composable kind', () => {
  // A sample input per kind: the composed message must be complete and use a real category
  const samples: { [K in ComposableKind]: ComposerInputs[K] } = {
    pace_checkin: { goal: goal(), localDate: '2026-12-17', localHour: 19 },
    streak_at_risk: { streak: 5 },
    milestone: { goal: running(), threshold: 80 },
    finished_early: { goal: running({ done: 100 }), localDate: '2026-12-22' },
    family_finishes: { finishers: ['Layla'] },
    lapse_d3: { localDate: '2026-12-12' },
    planning_joined: { localDate: '2026-12-01' },
    planning_month_end: { localDate: '2026-12-28', goalsOnTrack: 1, goalsTotal: 2 },
    planning_no_goals: { localDate: '2026-12-03', lastMonthGoals: [] },
    like: { likerName: 'A', goalTitle: 'B' },
    nudge: {},
    join_request: { requesterName: 'A', groupName: 'G' },
    goal_type_proposal: { what: 'type', proposerName: 'A', typeName: 'T' },
    goal_type_decision: { what: 'type', approved: true, typeName: 'T' },
    challenge_started: { durationDays: 7 },
    challenge_winner: { audience: 'winner' },
    challenge_judging: {},
    test: {},
  };

  it.each(Object.keys(samples) as ComposableKind[])('%s has a title, body and same-origin url', (kind) => {
    const c = compose(kind, samples[kind] as never);
    expect(c.title.length).toBeGreaterThan(0);
    expect(c.body.length).toBeGreaterThan(0);
    expect(c.url).toMatch(/^\//);
    expect(KIND_CATEGORY[kind]).toBeDefined();
    expect(`${c.title} ${c.body}`).not.toMatch(/undefined|NaN|null|\[object/);
  });

  it('keeps every title short enough for a lock screen', () => {
    for (const kind of Object.keys(samples) as ComposableKind[]) {
      expect(compose(kind, samples[kind] as never).title.length).toBeLessThanOrEqual(65);
    }
  });
});

describe('goals that are not one month', () => {
  const behind = { neededToday: 12, paceDelta: -12, daysLeft: 20 };
  const checkin = (o: Partial<GoalFacts>) =>
    compose('pace_checkin', { goal: goal({ ...behind, ...o }), localDate: '2026-12-17', localHour: 19 }).body;

  it('names the season instead of the month', () => {
    expect(checkin({ monthGoal: false, seasonName: 'Ramadan 2027' })).toBe(
      "You're 12 pages behind for Ramadan 2027. Logging 12 tonight puts you back on pace.",
    );
  });

  it('names no period for other dates', () => {
    expect(checkin({ monthGoal: false })).toBe("You're 12 pages behind. Logging 12 tonight puts you back on pace.");
    expect(checkin({ monthGoal: false, frequencyType: 'daily', target: 12 })).toBe("Tonight's 12 pages keeps you on track.");
  });

  it('offers a stretch goal without promising the rest of a month', () => {
    const body = compose('finished_early', {
      goal: goal({ monthGoal: false, done: 300, daysElapsed: 60, daysLeft: 30 }),
      localDate: '2026-12-17',
    }).body;
    expect(body).toBe('Nicely done. Want a stretch goal? 150 more pages fits your pace.');
  });
});
