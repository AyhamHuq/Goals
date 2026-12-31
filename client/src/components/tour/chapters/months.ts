import type { Chapter } from '../types';

/*
 * New month and Welcome back come before Today only at certain times, so practice has them on pages
 * of their own (practice/TodayScreens.tsx).
 */
const months: Chapter = {
  order: 9,
  id: 'months',
  name: 'Month to month',
  line: 'New months, coming back, and History',
  path: '/dashboard/new-month',
  steps: [
    {
      title: 'A new month',
      text: "In its first week, if it has no one-month goals yet, Today offers last month's with suggested targets.",
      target: 'new-month',
    },
    {
      title: 'Carry them over',
      text: 'Leave out what you do not want, change a target if you like, then start the month.',
      target: 'new-month',
      ring: 'new-month-start',
      do: { event: 'goals-carried-over' },
      // Today would open on New month again in the first week
      skipDoesIt: true,
    },
    {
      title: 'Longer goals carry on',
      text: 'Only one-month goals need this. The rest keep going by themselves.',
      path: '/dashboard',
      target: { name: 'goal-card', of: (f) => f.goals.reading },
    },
    {
      title: 'Coming back after a break',
      text: 'After three quiet days you get a fresh plan from where you are now, not a pile of missed days.',
      path: '/dashboard/welcome-back',
      target: 'plan',
    },
    {
      title: 'Lower a target',
      text: 'If a goal is out of reach, the app offers a lower target. You can also keep your plan as it is.',
      target: { name: 'plan-row', of: (f) => f.goals.reading },
    },
    {
      title: 'Open History',
      text: 'Every finished month is kept here.',
      target: 'nav-history',
      do: { at: '/history' },
    },
    {
      title: 'How a month went',
      text: 'See the goals you completed, the days you closed out and the final results. You can copy its one-month goals into this month.',
      path: '/history',
      target: 'month-detail',
    },
  ],
  ending: {
    title: 'Every month is a fresh start',
    text: 'Carry over what still matters. If you have been away, start again from where you are.',
  },
};

export default months;
