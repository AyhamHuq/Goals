import { lapseEmail, planningEmail, recapEmail } from '../emails';
import type { LapseEmailInput, PlanningEmailInput, RecapEmailInput } from '../emails';
import { unsubscribeUrl, verifyUnsubscribe } from '../unsubscribe';
import type { GoalFacts } from '../types';

const USER = '11111111-1111-4111-8111-111111111111';

function goal(overrides: Partial<GoalFacts> = {}): GoalFacts {
  return {
    goalId: 'g1',
    title: 'Read 300 pages',
    unit: 'pages',
    frequencyType: 'total',
    goalType: 'accumulation',
    target: 300,
    done: 120,
    percentage: 40,
    paceDelta: -10,
    neededToday: 12,
    daysLeft: 20,
    ...overrides,
  };
}

const recapInput = (overrides: Partial<RecapEmailInput> = {}): RecapEmailInput => ({
  userId: USER,
  name: 'Sam',
  weekLabel: 'Nov 9 – 15',
  daysLogged: 5,
  streak: 12,
  goals: [goal(), goal({ goalId: 'g2', title: 'Run', unit: 'km', target: 60, done: 61.5, percentage: 100 })],
  bestDay: { day: 'Thursday', note: 'You logged three goals.' },
  family: ['Layla finished Reading.', 'Adam cheered your run.'],
  groupName: 'The Huqs',
  ...overrides,
});

/** Every href in the html. */
const hrefs = (html: string) => [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, '&'));

describe('recapEmail', () => {
  it('has the week in the subject and the designed pieces in the body', () => {
    const { subject, html, text } = recapEmail(recapInput());
    expect(subject).toBe('Your week: 5 of 7 days logged');
    for (const body of [html, text]) {
      expect(body).toContain('Your week, Sam');
      expect(body).toContain('Nov 9 – 15');
      expect(body).toContain('Read 300 pages');
      expect(body).toContain('120 / 300 pages');
      expect(body).toContain('61.5 / 60 km');
      expect(body).toContain('Best day');
      expect(body).toContain('Thursday');
      expect(body).toContain('You logged three goals.');
      expect(body).toContain('Your family');
      expect(body).toContain('Layla finished Reading.');
      expect(body).toContain('12');
    }
    expect(html).toContain('5 of 7');
    expect(text).toContain('5 of 7');
  });

  it('leaves out the best day, the family list and an empty streak when there is none', () => {
    const { html, text } = recapEmail(recapInput({ bestDay: undefined, family: [], streak: 0 }));
    for (const body of [html, text]) {
      expect(body).not.toContain('Best day');
      expect(body).not.toContain('Your family');
      expect(body).not.toContain('streak');
    }
  });

  it('explains why it was sent and links the footer to the one-click unsubscribe and to settings', () => {
    const { html, text, listUnsubscribeUrl } = recapEmail(recapInput());
    expect(listUnsubscribeUrl).toBe(unsubscribeUrl(USER, 'recap'));
    expect(verifyUnsubscribe(new URL(listUnsubscribeUrl as string, 'https://goals.test').searchParams.get('token') ?? '')).toEqual({
      userId: USER,
      category: 'recap',
    });
    for (const body of [html, text]) {
      expect(body).toContain('You get this because Weekly recap is on.');
      expect(body).toContain('Turn off this email');
      expect(body).toContain('Change what you get');
    }
    expect(hrefs(html)).toContain(listUnsubscribeUrl);
    expect(hrefs(html)).toContain('/?notifications=1'); // appOrigin() is empty in tests
    expect(text).toContain(listUnsubscribeUrl as string);
    expect(text).toContain('/?notifications=1');
  });

  it('escapes every member-supplied string in the html and leaves the text as typed', () => {
    const evil = '<script>alert(1)</script>';
    const { html, text } = recapEmail(
      recapInput({
        name: evil,
        weekLabel: evil,
        goals: [goal({ title: evil, unit: evil })],
        bestDay: { day: evil, note: evil },
        family: [evil],
        groupName: evil,
      }),
    );
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(text).toContain(evil);
  });

  it('uses no exclamation marks', () => {
    const { subject, html, text } = recapEmail(recapInput());
    for (const s of [subject, text, html.replace(/<!doctype html>/i, '')]) expect(s).not.toContain('!');
  });

  it('draws a progress bar per goal, clamped to the track', () => {
    const { html } = recapEmail(recapInput({ goals: [goal({ percentage: 40 }), goal({ percentage: 250 }), goal({ percentage: -5 })] }));
    expect(html).toContain('width="40%"');
    expect(html).toContain('width="100%"');
    expect(html).not.toContain('width="250%"');
    expect(html).not.toContain('width="-5%"');
  });

  it('is a table layout with inline styles and no style or script blocks', () => {
    const { html } = recapEmail(recapInput());
    expect(html).toContain('<table');
    expect(html).toContain('max-width:560px');
    expect(html).not.toMatch(/<style|<script/i);
  });
});

const lapseInput = (overrides: Partial<LapseEmailInput> = {}): LapseEmailInput => ({
  userId: USER,
  step: 'd7',
  name: 'Sam',
  goals: [goal()],
  smallStep: '5 pages',
  ...overrides,
});

describe('lapseEmail', () => {
  it('day 7: the goals where they stand and a button for the smallest step', () => {
    const { subject, html, text, listUnsubscribeUrl } = lapseEmail(lapseInput());
    expect(subject).toBe('Your goals are still here, Sam');
    for (const body of [html, text]) {
      expect(body).toContain('Your goals are still here, Sam');
      expect(body).toContain('Read 300 pages');
      expect(body).toContain('120 / 300 pages');
      expect(body).toContain('Log 5 pages');
      expect(body).toContain('You get this because Welcome back is on.');
    }
    expect(listUnsubscribeUrl).toBe(unsubscribeUrl(USER, 'welcome_back'));
  });

  it('day 7 without a small step: a plain Open Goals button', () => {
    const { html, text } = lapseEmail(lapseInput({ smallStep: undefined }));
    expect(html).toContain('Open Goals');
    expect(text).toContain('Open Goals');
    expect(html).not.toContain('Log undefined');
  });

  it('day 14: goes quiet, says what is saved and pauses reminders', () => {
    const { subject, html, text, listUnsubscribeUrl } = lapseEmail(lapseInput({ step: 'd14' }));
    expect(subject).toBe("We'll go quiet for now");
    for (const body of [html.replace(/&#39;/g, "'"), text]) {
      expect(body).toContain("We'll go quiet for now");
      expect(body).toContain('goals and history are saved');
      expect(body).toContain("we've paused reminders until you log again");
      expect(body).toContain('Open Goals');
      expect(body).not.toContain('Read 300 pages');
    }
    expect(listUnsubscribeUrl).toBe(unsubscribeUrl(USER, 'welcome_back'));
  });

  it('escapes the name, goals and small step', () => {
    const evil = '"><img src=x onerror=alert(1)>';
    const { html } = lapseEmail(lapseInput({ name: evil, smallStep: evil, goals: [goal({ title: evil })] }));
    expect(html).not.toContain('<img');
  });

  it('uses no exclamation marks', () => {
    for (const step of ['d7', 'd14'] as const) {
      const { subject, text } = lapseEmail(lapseInput({ step }));
      expect(subject + text).not.toContain('!');
    }
  });
});

const planningInput = (overrides: Partial<PlanningEmailInput> = {}): PlanningEmailInput => ({
  userId: USER,
  name: 'Sam',
  monthLabel: 'December',
  lastMonth: { done: 2, total: 3, label: 'November' },
  suggestions: [
    { title: 'Read', target: 300, unit: 'pages' },
    { title: 'Run', target: 40.5, unit: 'km' },
  ],
  ...overrides,
});

describe('planningEmail', () => {
  it('names the month, last month, the suggested goals and the plan button', () => {
    const { subject, html, text, listUnsubscribeUrl } = planningEmail(planningInput());
    expect(subject).toBe('Your December, ready to go');
    for (const body of [html, text]) {
      expect(body).toContain('Your December, ready to go');
      expect(body).toContain('November: 2 of 3 goals done');
      expect(body).toContain('Read');
      expect(body).toContain('300 pages');
      expect(body).toContain('40.5 km');
      expect(body).toContain('Plan December');
      expect(body).toContain('You get this because Planning is on.');
    }
    expect(listUnsubscribeUrl).toBe(unsubscribeUrl(USER, 'planning'));
  });

  it('leaves out the suggestions and last month when there is nothing to show', () => {
    const { html, text } = planningEmail(planningInput({ suggestions: [], lastMonth: { done: 0, total: 0, label: 'November' } }));
    for (const body of [html, text]) {
      expect(body).not.toContain('Suggested');
      expect(body).not.toContain('November');
      expect(body).toContain('Plan December');
    }
  });

  it('escapes suggestions and labels', () => {
    const evil = '<b onmouseover=1>';
    const { html } = planningEmail(
      planningInput({ monthLabel: evil, lastMonth: { done: 1, total: 2, label: evil }, suggestions: [{ title: evil, target: 1, unit: evil }] }),
    );
    expect(html).not.toContain('<b onmouseover');
  });
});
