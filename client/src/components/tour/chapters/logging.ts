import { shiftDay } from '../../../practice/data';
import type { Family } from '../../../practice/family';
import type { PracticeEvent } from '../../../practice/store';
import type { Chapter, TargetName } from '../types';

const reading = (f: Family) => f.goals.reading;
const logButton: TargetName = { name: 'log-button', of: reading };
const yesterday = (f: Family) => shiftDay(f.today, -1);
const tomorrow = (f: Family) => shiftDay(f.today, 1);
const loggedFor = (event: PracticeEvent) => (event.type === 'logged' ? event.entry.logged_for : '');

const logging: Chapter = {
  order: 2,
  id: 'logging',
  name: 'Logging',
  line: 'Other units, missed days and logging ahead',
  steps: [
    {
      title: 'Open the log sheet',
      text: 'Tap Log on your reading goal.',
      target: logButton,
      do: { shows: 'log-sheet' },
    },
    {
      title: 'Suggested amounts',
      text: 'These come from your plan. Tap one, or type any number.',
      needs: 'log-sheet',
      target: 'log-amounts',
    },
    {
      title: 'Log in another unit',
      text: 'Counted chapters instead of pages? Pick chapters and type how many. The app converts them for you.',
      needs: 'log-sheet',
      target: 'log-sheet',
      ring: 'log-unit-chapters',
      do: { shows: 'log-converted' },
      how: [{ click: 'log-unit-chapters' }, { fill: 'log-amount', with: '2' }],
    },
    {
      title: 'Add a note and save',
      text: 'A note is optional. It stays with the entry, and your family can read it. Then tap the Log button.',
      needs: 'log-sheet',
      target: 'log-sheet',
      ring: 'log-save',
      do: { event: 'logged' },
      how: [{ fill: 'log-note', with: 'Read on the train' }, { click: 'log-save' }],
    },
    {
      title: 'Missed a day? Pick it here',
      text: 'Tap yesterday. Dots mark the days you closed out, and the arrows go to other weeks.',
      target: 'week',
      do: { shows: { name: 'day', of: yesterday } },
      // On a Sunday yesterday is in the week before
      how: [{ click: [{ name: 'week-day', of: yesterday }, 'week-previous'] }, { click: { name: 'week-day', of: yesterday } }],
      skipDoesIt: true,
    },
    {
      title: 'Log it for that day',
      text: 'Tap Log and save. It counts for the day you picked, so your streak joins back up.',
      target: logButton,
      do: { event: 'logged', if: (e, f) => loggedFor(e) === yesterday(f) },
      how: [{ click: logButton }, { click: 'log-save' }],
    },
    {
      title: 'Look ahead',
      text: 'Tap a day to come. Each goal shows what the plan asks for that day.',
      target: 'week',
      do: { shows: 'day-ahead' },
      // On a Saturday tomorrow is in the week after
      how: [{ click: [{ name: 'week-day', of: tomorrow }, 'week-next'] }],
      skipDoesIt: true,
    },
    {
      title: 'Log ahead',
      text: 'You can log on that day too. It counts when the day arrives, not before.',
      target: logButton,
      do: { event: 'logged', if: (e, f) => loggedFor(e) > f.today },
      how: [{ click: logButton }, { click: 'log-save' }],
    },
    {
      title: 'Come back to today',
      text: 'Back to today takes you to the current day from anywhere.',
      target: ['back-to-today', 'day'],
      do: { hides: 'back-to-today' },
      skipDoesIt: true,
    },
    {
      title: 'Open a goal',
      text: 'Tap the name of your reading goal.',
      target: { name: 'goal-card', of: reading },
      do: { used: { name: 'goal-card', of: reading } },
    },
    {
      title: 'Your line and the plan',
      text: 'The solid line is what you did. The dashed line is the plan. Above them you see if you will finish in time.',
      needs: { name: 'goal-chart', of: reading },
      target: { name: 'goal-chart', of: reading },
    },
    {
      title: 'Fix a mistake',
      text: 'Every entry can be changed or deleted here. Tap the pencil on this one, change it and save.',
      needs: { name: 'goal-chart', of: reading },
      target: ['entry-form', 'entry'],
      ring: ['entry-save', 'entry-edit'],
      do: { event: 'entry-edited' },
      how: [{ click: 'entry-edit' }, { fill: 'entry-amount', with: '12' }, { click: 'entry-save' }],
    },
  ],
  ending: {
    title: "That's logging",
    text: 'Log in the unit you counted, for the day it happened. If you miss a day, go back and fill it in.',
  },
};

export default logging;
