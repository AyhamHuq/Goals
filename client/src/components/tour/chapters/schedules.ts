import type { Chapter, TargetName } from '../types';

const weekday = (name: string): TargetName => ({ name: 'weekday', of: () => name });

const schedules: Chapter = {
  order: 4,
  id: 'schedules',
  name: 'Longer goals and schedules',
  line: 'Seasons, rest days and your own pace',
  steps: [
    {
      title: 'Start another goal',
      text: 'Tap New goal, or + on a phone. Then tap Fitness.',
      target: 'new-goal',
      do: { shows: 'goal-how-much' },
      how: [{ click: 'new-goal' }, { click: { name: 'goal-type', of: (f) => f.types.fitness } }],
    },
    {
      title: 'Make it longer',
      text: 'Pick Several months, a season, or My own dates. A goal can run for up to five years.',
      needs: 'goal-how-much',
      target: 'goal-when',
      ring: 'when-months',
      do: { shows: 'when-dates' },
    },
    {
      title: 'Seasons',
      text: 'A season is a stretch of days your family shares, such as Ramadan. If your admin moves its dates, goals on it move too.',
      needs: 'when-dates',
      target: 'when-season',
    },
    {
      title: 'How much in all?',
      text: 'Type one number for the whole time. Then tap Next: your schedule.',
      needs: 'when-dates',
      target: 'goal-form',
      ring: 'goal-next',
      do: { shows: 'schedule-slider' },
      how: [{ fill: 'goal-target', with: '1500' }, { click: 'goal-next' }],
    },
    {
      title: 'Steady or aggressive?',
      text: 'Steady spreads the work evenly. Toward Aggressive, more of it comes early. Move the slider and watch the curve.',
      needs: 'schedule-slider',
      target: 'schedule-pace',
      ring: 'schedule-slider',
      // Not `used`: the slider moves down as the curve changes, so the click can land beside it
      do: { shows: 'schedule-early' },
      how: [{ fill: 'schedule-slider', with: '0.6' }],
    },
    {
      title: 'Add a rest day',
      text: 'Under Advanced, tap a weekday. You are never behind on a rest day.',
      needs: 'schedule-slider',
      target: 'schedule-advanced',
      ring: ['weekdays', 'schedule-advanced-open'],
      do: { used: 'weekdays' },
      // On a phone Advanced has to be opened first
      how: [{ click: [weekday('Saturday'), 'schedule-advanced-open'] }, { click: weekday('Sunday') }],
    },
    {
      title: 'Rest days and streaks',
      text: 'A rest day still needs a log or a close-out to keep your streak.',
      needs: 'schedule-slider',
      target: ['rest-days', 'schedule-advanced'],
    },
    {
      title: 'Your own amounts, and dates off',
      text: 'Set each month yourself, or take dates off for a trip. The other days pick up the work.',
      needs: 'schedule-slider',
      target: 'schedule-advanced',
    },
    {
      title: 'Go to your plan',
      text: 'Tap Next: check your plan. The last step shows everything together.',
      needs: 'schedule-slider',
      target: 'goal-form',
      ring: 'goal-next',
      do: { shows: 'goal-review' },
    },
    {
      title: 'Where you should be',
      text: 'These are the amounts to reach along the way, so you know what you are signing up for.',
      needs: 'goal-review',
      target: ['goal-checkpoints', 'goal-review'],
    },
    {
      title: 'Check your plan',
      text: 'Tap a line to change it. Create the goal when it looks right.',
      needs: 'goal-form',
      target: 'goal-form',
      ring: 'goal-next',
      do: { event: 'goal-created' },
    },
    {
      title: 'Coming up and Ended',
      text: 'Goals that start later wait under Coming up. Finished ones are listed below them.',
      target: 'other-goals',
    },
  ],
  ending: {
    title: "That's a longer goal",
    text: 'Pick your dates, your pace and your rest days. You can change the schedule any time from the goal.',
  },
};

export default schedules;
