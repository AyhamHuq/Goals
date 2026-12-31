import { newestGoal } from '../names';
import type { Chapter } from '../types';

const proposals: Chapter = {
  order: 7,
  id: 'proposals',
  name: 'New types and units',
  line: 'Propose one and see it approved',
  steps: [
    {
      title: 'Nothing fits?',
      text: 'Tap New goal, or + on a phone. Then tap Propose a type.',
      target: 'new-goal',
      do: { shows: 'goal-propose' },
      how: [{ click: 'new-goal' }, { click: 'propose-type' }],
    },
    {
      title: 'Describe it',
      text: 'Give it a name, an icon and a unit. Then tap Continue to goal details.',
      needs: 'goal-propose',
      target: 'goal-form',
      ring: 'goal-next',
      do: { shows: 'goal-amount' },
      how: [{ fill: 'type-name', with: 'Baking' }, { fill: 'type-unit', with: 'loaves' }, { click: 'goal-next' }],
    },
    {
      title: 'Send it',
      text: 'Finish your goal as usual, then tap Create and send for approval.',
      needs: 'goal-amount',
      target: 'goal-form',
      ring: 'goal-next',
      do: { event: 'goal-created' },
      how: [{ fill: 'goal-target', with: '4' }, { click: 'goal-next' }],
      skipDoesIt: true,
    },
    {
      title: 'An admin decides',
      text: 'A goal with a new type shows Waiting until an admin approves it, like this one. You can log once it is approved.',
      target: 'goal-waiting',
    },
    {
      title: 'Approved',
      text: 'Juniper is the admin here and has just said yes to yours. The goal is ready to log, and anyone in the family can use the type.',
      target: { name: 'goal-card', of: newestGoal },
    },
    {
      title: 'Not approved',
      text: 'This one was turned down, with a note from the admin. Move it to a type that exists, or delete it. On a computer, tap the goal first.',
      target: ['move-goal', 'goal-not-approved', 'goal-list'],
      do: { hides: 'goal-not-approved' },
      // On a phone the button opens the goal's form; on a computer it is all in the panel
      how: [
        { click: ['move-start', 'goal-not-approved'] },
        { click: 'move-suggested' },
        { fill: ['move-target', 'goal-target'], with: '120' },
        { click: ['move-save', 'goal-next'] },
      ],
    },
    {
      title: 'New units work the same way',
      text: 'When you make a goal, + New unit adds a unit to its type. You say how much one of it is worth, so amounts can be converted.',
    },
  ],
  ending: {
    title: "That's a proposal",
    text: 'If nothing fits, propose it. An admin decides, and you can log as soon as it is approved.',
  },
};

export default proposals;
