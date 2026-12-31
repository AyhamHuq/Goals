import type { Chapter } from '../types';

const bigGoals: Chapter = {
  order: 6,
  id: 'big-goals',
  name: 'Big goals',
  line: 'Split something big into smaller goals',
  steps: [
    {
      title: 'Something bigger',
      text: 'A big goal is something like a race or a trip. You do not log it, and it never counts in your pace or streak.',
      target: 'new-goal',
    },
    {
      title: 'Start one',
      text: 'Tap New goal, or + on a phone. Then tap A big goal.',
      target: 'new-goal',
      do: { shows: 'big-goal-start' },
      how: [{ click: 'new-goal' }, { click: 'big-goal-entry' }],
    },
    {
      title: 'Split it, or keep it in sight',
      text: 'Split it into smaller goals for things you can log. Or just keep it in sight as a reminder on Today.',
      needs: 'big-goal-start',
      target: 'big-goal-how',
    },
    {
      title: 'Name it',
      text: 'Try "Run a sub-20 5K". You can add why it matters and a date. Then tap Next: smaller goals.',
      needs: 'big-goal-start',
      target: 'big-goal-form',
      // The step before leaves the form scrolled down, past the name
      ring: 'big-goal-name',
      do: { shows: 'big-goal-split' },
      how: [{ fill: 'big-goal-name', with: 'Run a sub-20 5K' }, { click: 'big-goal-next' }],
    },
    {
      title: 'What would get you there?',
      text: 'Keep the suggestions you like, change the amounts, or add your own. Type the time you run now, then tap the button.',
      needs: 'big-goal-split',
      target: 'big-goal-form',
      ring: 'big-goal-next',
      do: { event: 'big-goal-created' },
      how: [{ fill: 'suggestion-from', with: '24' }, { click: 'big-goal-next' }],
      skipDoesIt: true,
    },
    {
      title: 'All in one place',
      text: 'Its page shows how each smaller goal is going.',
      needs: 'big-goal-achieved',
      target: ['smaller-goals', 'big-goal-head'],
    },
    {
      title: 'Mark it achieved',
      text: 'Tap Mark as achieved. You decide when it is done, and you can undo it if you were early.',
      needs: 'big-goal-achieved',
      target: 'big-goal-achieved',
      do: { event: 'big-goal-updated', if: (e) => e.type === 'big-goal-updated' && e.bigGoal.achieved_on !== null },
    },
  ],
  ending: {
    title: "That's a big goal",
    text: 'Name it, split it into goals you can log, and decide yourself when you got there.',
  },
};

export default bigGoals;
