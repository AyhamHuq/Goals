import type { Chapter } from '../types';

/** My notifications, which the first step opens */
const settings = 'notification-settings';

const notifications: Chapter = {
  order: 10,
  id: 'notifications',
  name: 'Notifications',
  line: 'When to hear from the app, and how often',
  steps: [
    {
      title: 'Open My notifications',
      text: 'On a phone it is behind your picture on Today.',
      // In the sidebar on a computer; on a phone in the sheet that the picture opens
      target: ['nav-notifications', 'profile'],
      do: { shows: settings },
    },
    {
      title: 'Reminders',
      text: 'These are the check-ins on your goals and the warning before a streak ends. Turning them off leaves the other kinds on.',
      needs: settings,
      target: 'reminders',
    },
    {
      title: 'Smart timing',
      text: 'The app learns when you usually log and checks in around then. Turn it off to pick an hour yourself.',
      needs: settings,
      target: 'smart-timing',
    },
    {
      title: 'Set your quiet hours',
      text: 'Push notifications wait until these hours are over. Tap the hours, then change one.',
      needs: settings,
      target: 'quiet-hours',
      do: { event: 'notifications-changed', if: (e) => 'patch' in e && ('quiet_start' in e.patch || 'quiet_end' in e.patch) },
      how: [{ click: 'quiet-hours-edit' }, { fill: 'quiet-hours-start', with: '21' }],
    },
    {
      title: 'Most per day',
      text: 'One, two or three. The limit is for push notifications, not emails.',
      needs: settings,
      target: 'most-per-day',
    },
    {
      title: 'What to send, and where',
      text: 'Turn each kind on or off. Some come as a push, some by email, and some as both.',
      needs: settings,
      target: 'what-to-send',
    },
    {
      title: 'This phone',
      text: 'Each phone or computer is turned on separately. On an iPhone, add the app to your Home Screen first.',
      needs: settings,
      target: 'this-phone',
    },
    {
      title: 'What a check-in looks like',
      text: 'It can open the log with an amount filled in, or remind you again later. After 14 quiet days the reminders stop until you log again.',
    },
  ],
  ending: {
    title: 'You decide what reaches you',
    text: 'Change any of this whenever you like, in My notifications.',
  },
};

export default notifications;
