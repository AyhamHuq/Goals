import { AxiosError, AxiosHeaders } from 'axios';
import type { AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import type { GroupDetail } from '../api/groups';
import { localToday } from '../utils/goalMonth';
import { compareGroup } from './compare';
import { Refusal, approvedUnits, entriesOf, monthDays, plainUnit } from './data';
import type { TypeRow } from './data';
import {
  bigGoals,
  goalOn,
  goalTypes,
  groupDashboard,
  historyPeriods,
  personalDashboard,
  recentPace,
  seasonSummaries,
  smallerGoals,
} from './figures';
import type { PracticeAdapter } from './practiceMode';
import type { PracticeStore } from './store';

/*
 * The practice family's side of every API call a member's screens make. A call that is not in this
 * table (Manage group, claims, joining, push) is refused here: nothing is ever passed on.
 */

interface Call {
  store: PracticeStore;
  me: string;
  /** The ids in the path, in order */
  ids: string[];
  /** Query parameters */
  query: Record<string, string | undefined>;
  // Bodies are what api/*.ts sends, typed there; the store checks what they ask for
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
}

/** Whose data is asked for: the member's own unless they name someone else in the family. */
function whose({ store, me, query }: Call): string {
  const id = query.user_id ?? me;
  if (!store.data.members.some((m) => m.id === id)) throw new Refusal(404, 'User not found');
  return id;
}

function mine({ me, ids }: Call): void {
  if (ids[0] !== me) throw new Refusal(404, 'User not found');
}

function goalInFamily({ store }: Call, id: string | undefined): string {
  const goal = store.data.goals.find((g) => g.id === id);
  if (!goal) throw new Refusal(404, 'Goal not found');
  return goal.id;
}

function periodIn(value: string | undefined): string {
  if (!value || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) throw new Refusal(400, 'period_key must be YYYY-MM');
  return value;
}

const cheers = (liked_by: string[]) => ({ like_count: liked_by.length, liked_by });

/** A type just proposed, as the API answers it: with all its units. */
const proposedType = (type: TypeRow) => ({
  id: type.id,
  name: type.name,
  icon: type.icon,
  sort_order: type.sort_order,
  goal_type: type.goal_type,
  units: type.status === 'approved' ? approvedUnits(type) : type.units.map(plainUnit),
  goals_this_month: 0,
});

function currentGroup({ store }: Call): GroupDetail {
  return {
    ...store.data.group,
    members: store.data.members.map(({ id, display_name, avatar_color, role }) => ({
      id,
      display_name,
      avatar_color,
      role: role ?? 'member',
      claimed: true,
    })),
    closeout_reminder_enabled: true,
  };
}

function compare({ store, query }: Call) {
  const season = store.data.seasons.find((s) => s.id === query.season_id);
  if (query.season_id && !season) throw new Refusal(404, 'Season not found');
  return compareGroup(store.data, query.category_id ?? '', season ?? periodIn(query.period_key), query.reference_date ?? localToday());
}

function bigGoalDetail({ store, me, ids, query }: Call) {
  const row = store.data.bigGoals.find((b) => b.id === ids[0]);
  if (!row) throw new Refusal(404, 'Big goal not found');
  const day = query.day ?? localToday();
  return {
    ...bigGoals(store.data, row.user_id, me).find((b) => b.id === row.id),
    goals: smallerGoals(store.data, row.id, row.user_id !== me).map((g) => goalOn(store.data, g, day.slice(0, 7), day)),
  };
}

const bigGoalOf = ({ store, me }: Call, id: string) => bigGoals(store.data, me, me).find((b) => b.id === id);

function monthsGoals(call: Call) {
  const userId = whose(call);
  const { first, last } = monthDays(periodIn(call.query.period_key));
  return call.store.data.goals.filter(
    (g) =>
      g.user_id === userId && g.start_date <= last && g.end_date >= first && (userId === call.me || g.status === 'active'),
  );
}

function dashboardOf(call: Call) {
  const userId = whose(call);
  const { period_key, reference_date } = call.query;
  return personalDashboard(call.store.data, userId, periodIn(period_key), reference_date ?? localToday(), {
    activeOnly: userId !== call.me,
  });
}

function goalCheers(call: Call) {
  const goalId = goalInFamily(call, call.ids[0]);
  const likes_by_date: Record<string, string[]> = {};
  for (const c of call.store.data.cheers) {
    if (c.goal_id === goalId) (likes_by_date[c.day] ??= []).push(c.user_id);
  }
  return { likes_by_date };
}

function closeOutsBetween(call: Call) {
  const userId = whose(call);
  const { from = '', to = '' } = call.query;
  const days = call.store.data.closeOuts.filter((c) => c.user_id === userId && c.day >= from && c.day <= to);
  return { completions: days.map((c) => c.day).sort() };
}

/** `METHOD /path` with a `*` for each id. An exact path comes before one with a `*` in its place. */
const ROUTES: Record<string, (call: Call) => unknown> = {
  'GET /me': ({ store }) => ({
    authUser: { id: store.meId, email: 'you@practice.example', name: store.me.display_name },
    member: store.me,
    pendingRequest: null,
  }),
  'GET /auth-config': () => ({ google: false }),
  'GET /users': ({ store }) => store.data.members,
  'PATCH /users/*/touch': (call) => (mine(call), call.store.touch()),
  'PATCH /users/*/preferences': (call) => (mine(call), call.store.updateNotifications(call.body), call.store.me),
  'GET /groups/current': currentGroup,

  'GET /categories': ({ store }) => goalTypes(store.data),
  'POST /categories': ({ store, me, body }) => {
    const type = store.proposeType(me, body);
    return { category: proposedType(type), status: type.status };
  },
  'POST /categories/*/units': ({ store, me, ids, body }) => {
    const unit = store.proposeUnit(me, ids[0], body);
    return { unit: plainUnit(unit), status: unit.status };
  },

  'GET /dashboard/personal': dashboardOf,
  'GET /dashboard/group': ({ store, query }) =>
    groupDashboard(store.data, periodIn(query.period_key), query.reference_date ?? localToday()),
  'GET /dashboard/group/compare': compare,

  'GET /goals': monthsGoals,
  'GET /goals/recent-pace': ({ store, me, query }) => {
    const pace = recentPace(store.data, me, query.category_id ?? '');
    if (!pace) throw new Refusal(404, 'Goal type not found');
    return pace;
  },
  'POST /goals': ({ store, me, body }) => store.createGoal(me, body),
  'POST /goals/carry-over': ({ store, me, body }) => store.carryOver(me, body.goals),
  'POST /goals/copy-from-previous': ({ store, me, body }) => ({
    copied: store.copyMonth(me, periodIn(body.from_period_key), periodIn(body.to_period_key)),
  }),
  'PUT /goals/*': ({ store, me, ids, body }) => store.updateGoal(me, ids[0], body),
  'DELETE /goals/*': ({ store, me, ids }) => store.deleteGoal(me, ids[0]),

  'GET /progress': (call) => entriesOf(call.store.data, goalInFamily(call, call.query.goal_id)).reverse(),
  'POST /progress': ({ store, me, body }) => store.log(me, body),
  'PUT /progress/*': ({ store, me, ids, body }) => store.editEntry(me, ids[0], body),
  'DELETE /progress/*': ({ store, me, ids }) => store.deleteEntry(me, ids[0]),

  'GET /daily-completions': closeOutsBetween,
  'POST /daily-completions': ({ store, me, body }) => store.closeOut(me, body.completed_date),
  'DELETE /daily-completions': ({ store, me, query }) => store.reopen(me, query.completed_date ?? ''),

  'GET /likes/goal/*': goalCheers,
  'POST /likes': ({ store, me, body }) => cheers(store.cheer(me, body.goal_id, body.date)),
  'DELETE /likes': ({ store, me, body }) => cheers(store.uncheer(me, body.goal_id, body.date)),

  'GET /seasons': ({ store }) => ({ seasons: seasonSummaries(store.data) }),

  'GET /big-goals': (call) => bigGoals(call.store.data, whose(call), call.me),
  'GET /big-goals/*': bigGoalDetail,
  'POST /big-goals': (call) => bigGoalOf(call, call.store.createBigGoal(call.me, call.body).id),
  'PUT /big-goals/*': (call) => bigGoalOf(call, call.store.updateBigGoal(call.me, call.ids[0], call.body).id),
  'DELETE /big-goals/*': ({ store, me, ids }) => store.deleteBigGoal(me, ids[0]),

  'GET /history': (call) => historyPeriods(call.store.data, whose(call)),
  // Only goals that were really tracked, not ones waiting for or refused approval
  'GET /history/*': (call) =>
    personalDashboard(call.store.data, whose(call), periodIn(call.ids[0]), localToday(), { activeOnly: true, history: true }),

  'GET /notifications/preferences': ({ store }) => store.data.notifications,
  'PATCH /notifications/preferences': ({ store, body }) => store.updateNotifications(body),
  'POST /notifications/test': ({ store }) => (store.sendTest(), { outcome: 'sent' }),
};

const TABLE = Object.entries(ROUTES).map(([route, answer]) => ({
  pattern: new RegExp(`^${route.replace(/\*/g, '([^/]+)')}$`),
  answer,
}));

function answer(store: PracticeStore, config: InternalAxiosRequestConfig): unknown {
  const [path, search] = (config.url ?? '').split('?');
  const call = `${(config.method ?? 'get').toUpperCase()} ${path}`;
  for (const { pattern, answer: handle } of TABLE) {
    const match = pattern.exec(call);
    if (!match) continue;
    return handle({
      store,
      me: store.meId,
      ids: match.slice(1),
      query: { ...Object.fromEntries(new URLSearchParams(search)), ...config.params },
      body: typeof config.data === 'string' && config.data ? JSON.parse(config.data) : (config.data ?? {}),
    });
  }
  throw new Refusal(404, 'Not part of the practice family');
}

/**
 * An axios adapter that answers from `store`. Every refusal is a 4xx other than 401 and 403: a 5xx
 * would be sent to the server's error log, and the other two can end the real session.
 */
export function practiceAdapterFor(store: PracticeStore): PracticeAdapter {
  return async (config) => {
    const respond = (status: number, body: unknown): AxiosResponse => ({
      // A copy, as from a server: the screens' cache must not change when the store does
      data: body === undefined ? '' : JSON.parse(JSON.stringify(body)),
      status,
      statusText: '',
      headers: new AxiosHeaders(),
      config,
    });
    try {
      return respond(200, answer(store, config));
    } catch (err) {
      if (!(err instanceof Refusal)) console.error('The practice family could not answer', err);
      const refusal = err instanceof Refusal ? err : new Refusal(400, 'That did not work in the practice family');
      throw new AxiosError(refusal.message, AxiosError.ERR_BAD_REQUEST, config, null, respond(refusal.status, refusal.body));
    }
  };
}
