import type { Chapter, TargetName } from '../types';

const card: TargetName = { name: 'goal-card', of: (f) => f.goals.reading };

const basics: Chapter = {
  order: 1,
  id: 'basics',
  name: 'The basics',
  line: 'Read a goal card, log, and keep a streak',
  intro: 'Read a goal card, log something, and see what keeps a streak going.',
  steps: [
    {
      title: 'This is a practice family',
      text: 'Juniper, Basil and Clover are made up. Nothing you do here is saved, and your own family sees none of it.',
    },
    {
      title: 'A goal card',
      text: 'The big number is how much you have done so far, out of your target.',
      target: card,
    },
    {
      title: 'The bar and the tick',
      text: 'The bar is how far you are. The dark tick is where you should be by today. Past the tick means you are on pace.',
      target: card,
    },
    {
      title: 'What the colors mean',
      text: 'Green is on pace. Amber is close, at least 80% of where you should be. Orange is behind.',
      target: 'goal-list',
    },
    {
      title: 'Tap Log on this goal',
      text: 'You can log any goal from its card.',
      target: { name: 'log-button', of: (f) => f.goals.reading },
      do: { shows: 'log-sheet' },
    },
    {
      title: 'Pick an amount, or type your own',
      text: 'Then tap the Log button at the bottom.',
      needs: 'log-sheet',
      target: 'log-sheet',
      ring: 'log-save',
      do: { event: 'logged' },
    },
    {
      title: 'Close out your day',
      text: 'Tap Close out when you are done for today. You can do it on a day with nothing to log, and tap again to undo.',
      target: 'close-out',
      do: { event: 'day-closed' },
    },
    {
      title: 'Your streak',
      text: 'One log of anything, or closing out, counts for the day. Miss a whole day and the streak starts again.',
      target: 'streak',
    },
  ],
  ending: {
    title: "That's the basics",
    text: 'Stay near the tick, and log or close out each day to keep your streak.',
  },
};

export default basics;
