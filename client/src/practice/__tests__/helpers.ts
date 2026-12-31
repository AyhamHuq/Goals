import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { vi } from 'vitest';
import type { NotificationPreferences } from '../../api/notifications';
import type { CreateGoalInput } from '../../api/goals';
import type { GoalType } from '../../types';
import { buildFamily } from '../family';
import { PracticeStore } from '../store';

/** Sets the clock to noon on `day`; timers stay real. */
export function setToday(day: string): void {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${day}T12:00:00`));
}

/** An empty family of me, Layla and Adam (an admin), as the server's compare tests have it. */
export function smallFamily() {
  const store = new PracticeStore({ display_name: 'Me', avatar_color: '#111111' }, {} as NotificationPreferences);
  const layla = store.addMember({ display_name: 'Layla', avatar_color: '#222222' }).id;
  const adam = store.addMember({ display_name: 'Adam', avatar_color: '#333333', role: 'admin' }).id;
  const type = (name: string, units: [string, number][], goal_type: GoalType = 'accumulation') =>
    store.proposeType(adam, { name, icon: 'book', goal_type, units: units.map(([unit, to_base]) => ({ name: unit, to_base })) }).id;
  const goal = (by: string, category_id: string, over: Partial<CreateGoalInput>) =>
    store.createGoal(by, { category_id, title: 'A goal', target_value: 100, unit: 'pages', frequency_type: 'total', ...over }).id;
  return { store, me: store.meId, layla, adam, type, goal };
}

/** The family as any chapter without a scenario gets it. */
export const wholeFamily = () => buildFamily({ display_name: 'Test Person', avatar_color: '#0288d1' });

/** Every request that really leaves the app, whatever sends it. */
export function watchNetwork() {
  const requests: string[] = [];
  const server = setupServer(http.all('*', () => HttpResponse.json({ real: true })));
  server.events.on('request:start', ({ request }) => {
    requests.push(`${request.method} ${new URL(request.url).pathname}`);
  });
  return { server, requests };
}
