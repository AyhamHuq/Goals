import { newestGoal } from '../names';
import type { Chapter } from '../types';

const newGoal: Chapter = {
  order: 3,
  id: 'new-goal',
  name: 'Making a goal',
  line: 'Types, units, and daily, weekly or total amounts',
  steps: [
    {
      title: 'Start a new goal',
      text: 'Tap New goal at the top of Today. On a phone it is the + button.',
      target: 'new-goal',
      do: { shows: 'goal-what' },
    },
    {
      title: 'Pick a type',
      text: 'Tap Fitness. Two people with a goal of the same type can race each other on the Family screen.',
      needs: 'goal-what',
      target: 'goal-types',
      ring: { name: 'goal-type', of: (f) => f.types.fitness },
      do: { shows: 'goal-how-much' },
    },
    {
      title: 'How much?',
      text: 'Type a target. Total is one number for the whole time. Daily and Weekly set an amount for each day or week.',
      needs: 'goal-how-much',
      target: 'goal-how-much',
      do: { used: 'goal-target' },
      how: [{ fill: 'goal-target', with: '600' }],
      skipDoesIt: true,
    },
    {
      title: 'Is it realistic?',
      text: 'This line compares your target with what you have averaged lately.',
      needs: 'goal-check',
      target: 'goal-check',
    },
    {
      title: 'By when?',
      text: 'This month or next month is the simplest. The next chapter covers longer goals.',
      needs: 'goal-check',
      target: 'goal-when',
    },
    {
      title: 'One log, one goal',
      text: 'A log counts toward one goal only. If you already have a goal like this, the app tells you.',
      needs: 'goal-check',
      target: 'goal-overlap',
    },
    {
      title: 'Create it',
      text: 'A name is optional. Without one, the app writes it for you. Tap Create goal.',
      needs: 'goal-form',
      target: 'goal-form',
      ring: 'goal-next',
      do: { event: 'goal-created' },
      skipDoesIt: true,
    },
    {
      title: 'Change your mind later',
      text: 'Open the goal to edit or delete it. Deleting a goal also deletes everything logged on it.',
      target: { name: 'goal-card', of: newestGoal },
    },
  ],
  ending: {
    title: "That's a goal made",
    text: 'Pick a type, an amount and a month. Everything can be changed later.',
  },
};

export default newGoal;
