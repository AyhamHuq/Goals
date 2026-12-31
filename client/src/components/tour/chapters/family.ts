import type { Family } from '../../../practice/family';
import type { Chapter, TargetName } from '../types';

/** The goal of Clover's to open: practice/scenarios/family.ts logs on it. */
export const cloversGoal = ({ store, people, types }: Family): string =>
  store.data.goals.find((g) => g.user_id === people.clover && g.category_id === types.reading)!.id;

const clover: TargetName = { name: 'person', of: (f) => f.people.clover };
/** In Clover's card on a computer; on a phone, under their name once that is tapped */
const goalOfClover: TargetName = { name: 'person-goal', of: cloversGoal };
const chaptersShown: TargetName = { name: 'race-unit', of: () => 'chapters' };

const family: Chapter = {
  order: 8,
  id: 'family',
  name: 'Family',
  line: 'Cheers, the race and the challenge',
  steps: [
    {
      title: 'Open Family',
      text: "Everyone in your family can see each other's goals here.",
      target: 'nav-family',
      do: { at: '/group' },
    },
    {
      title: 'See how someone is doing',
      text: 'By each name you see whether they logged today. Every bar is one of their goals, in the color of its pace.',
      path: '/group',
      target: clover,
    },
    {
      title: 'Open one of their goals',
      text: 'On a phone, tap Clover first. Then open “Finish the lighthouse series”. You see their entries and notes, but only they can change them.',
      target: [goalOfClover, clover],
      do: { shows: 'goal-sheet' },
    },
    {
      title: 'Cheer an entry',
      text: 'Tap the heart. You can give one cheer per goal each day, and they get a notification.',
      needs: 'goal-sheet',
      target: 'entry',
      ring: 'cheer',
      do: { event: 'cheered' },
    },
    {
      title: 'Race by goal type',
      text: 'Pick By goal type to see who is ahead. A type needs two people.',
      target: 'by-goal-type',
      do: { shows: 'race' },
    },
    {
      title: 'Change the unit',
      text: "Under Show in, pick chapters. Everyone's amounts are converted, so different units still compare.",
      needs: 'race',
      target: 'race-unit',
      do: { shows: chaptersShown },
      how: [{ click: 'race-unit' }, { click: { name: 'picker-item', of: () => 'chapters' } }],
    },
    {
      title: 'This month or a season',
      text: 'Over chooses the days that count.',
      needs: 'race',
      target: 'race-over',
    },
    {
      title: 'The challenge',
      text: 'When a gift card challenge is on, it shows here with the days left. An admin picks the leader and the winner.',
      target: 'challenge',
    },
    {
      title: 'Members',
      text: 'See who is in your group and who the admins are. On a phone it is behind your picture on Today.',
      path: '/members',
      target: 'members-list',
    },
  ],
  ending: {
    title: "That's your family",
    text: 'A cheer takes one tap. Look in on Family now and then, and see who logged today.',
  },
};

export default family;
