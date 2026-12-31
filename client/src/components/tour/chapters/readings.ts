import { weightGoal } from '../names';
import type { Chapter, TargetName } from '../types';

const weightCard: TargetName = { name: 'goal-card', of: weightGoal };
const logButton: TargetName = { name: 'log-button', of: weightGoal };

const readings: Chapter = {
  order: 5,
  id: 'readings',
  name: 'Weight and other readings',
  line: 'Weigh-ins, calories and changing direction',
  steps: [
    {
      title: 'Goals that follow a reading',
      text: 'For weight you log where you are now, not an amount to add up. The bar fills as you get closer to your target.',
      target: weightCard,
    },
    {
      title: 'Open the log sheet',
      text: 'Tap Log on the weight goal.',
      target: logButton,
      do: { shows: 'log-sheet' },
    },
    {
      title: 'Switch to Change',
      text: 'Pick Change. It starts with calories, and with the way your plan is going: Down.',
      needs: 'log-sheet',
      target: 'log-sheet',
      ring: 'log-by-change',
      do: { shows: 'log-down' },
    },
    {
      title: 'Log 500 calories down',
      text: 'Type 500, then tap the Log button. The app turns calories into pounds and moves your estimate.',
      needs: 'log-down',
      target: 'log-sheet',
      ring: 'log-save',
      do: { event: 'logged', if: (e) => e.type === 'logged' && e.entry.is_change },
      how: [{ click: 'log-down' }, { fill: 'log-amount', with: '500' }, { click: 'log-save' }],
    },
    {
      title: 'Now weigh in',
      text: 'Estimates drift. When you step on a scale, tap Log and save a Weigh-in. It corrects the number, and later changes carry on from there.',
      target: logButton,
      do: { event: 'logged', if: (e) => e.type === 'logged' && !e.entry.is_change },
      how: [{ click: logButton }, { click: 'log-by-reading' }, { fill: 'log-amount', with: '156.5' }, { click: 'log-save' }],
    },
    {
      title: 'Open the goal',
      text: 'Tap the name of the weight goal.',
      target: weightCard,
      do: { used: weightCard },
    },
    {
      title: 'One part at a time',
      text: 'This goal goes down first, then up a little. The card follows the part you are in, with its own target and end date.',
      needs: 'goal-parts',
      target: 'goal-parts',
    },
    {
      title: 'Changing direction',
      text: 'Want to lose, then hold, then gain? When you make or edit a goal, open Advanced in its schedule. You can add up to three turning points.',
      needs: 'goal-parts',
      target: 'goal-parts',
    },
  ],
  ending: {
    title: "That's a reading goal",
    text: 'Log changes day to day if you like, and weigh in now and then to keep the number right.',
  },
};

export default readings;
