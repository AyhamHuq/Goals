import type { CreateBigGoalInput, UpdateBigGoalInput } from '../api/bigGoals';
import type { ApprovalState, ProposeGoalTypeInput } from '../api/categories';
import type { CarryOverPick, CreateGoalInput } from '../api/goals';
import type { NotificationPreferences, NotificationPreferencesPatch, UserCategory } from '../api/notifications';
import type { CreateProgressInput, UpdateProgressInput } from '../api/progress';
import type { Goal, ProgressEntry, Season, User } from '../types';
import { localToday } from '../utils/goalMonth';
import { isMonthGoal } from '../utils/goalPlan';
import { carriedSchedule } from '../utils/goalSchedule';
import { previousPeriodKey } from '../utils/newMonth';
import { Refusal, approvedUnits, entriesOf, round2 } from './data';
import type { BigGoalRow, ChallengeRow, GoalRow, PracticeData, TypeRow, UnitRow } from './data';
import { canLogInUnit, changedGoal, newGoal } from './goalRules';
import { chainReadings, round4, sameName, toMainUnit } from './readingChain';
import { PRACTICE_ID } from './practiceMode';

/**
 * What someone just did in the practice family. `by` is who (the member unless the tour made a
 * relative do it).
 */
export type PracticeEvent = { by: string } & (
  | { type: 'logged' | 'entry-edited' | 'entry-deleted'; goal: Goal; entry: ProgressEntry }
  | { type: 'day-closed' | 'day-reopened'; day: string }
  | { type: 'cheered' | 'uncheered'; goal: Goal; day: string }
  | { type: 'goal-created' | 'goal-updated' | 'goal-deleted'; goal: Goal }
  | { type: 'goals-carried-over'; goals: Goal[] }
  | { type: 'type-proposed' | 'unit-proposed'; id: string; name: string }
  | { type: 'proposal-decided'; id: string; approved: boolean }
  | { type: 'big-goal-created' | 'big-goal-updated' | 'big-goal-deleted'; bigGoal: BigGoalRow }
  | { type: 'notifications-changed'; patch: NotificationPreferencesPatch }
  | { type: 'test-notification-sent' }
);

/** An event before it is known who did it. */
type Unsigned<E> = E extends unknown ? Omit<E, 'by'> : never;

const MAX_OPEN_BIG_GOALS = 20;
const OUTSIDE_GOAL_DATES = { error: 'outside_goal_dates', message: "That day is outside this goal's dates" };

const has = <T>(value: T | undefined, message: string): T => {
  if (value === undefined) throw new Refusal(404, message);
  return value;
};

/**
 * The practice family, in memory. The screens' calls (adapter.ts), the family it starts with and a
 * chapter's extras all go through these methods, so they follow the same rules; `by` is the
 * member doing it. Every method throws a Refusal for what the server would refuse.
 */
export class PracticeStore {
  data: PracticeData;
  readonly meId: string;
  private listeners = new Set<(event: PracticeEvent) => void>();
  private made = 0;
  private madeOn: string | null = null;

  constructor(me: Pick<User, 'display_name' | 'avatar_color'>, notifications: NotificationPreferences) {
    this.data = {
      group: { id: this.newId(), name: 'Practice family' },
      members: [],
      types: [],
      goals: [],
      entries: [],
      closeOuts: [],
      cheers: [],
      seasons: [],
      bigGoals: [],
      challenge: null,
      notifications,
    };
    this.meId = this.addMember(me).id;
  }

  // ── Events ────────────────────────────────────────────────────────────────

  /** Calls `listener` right after anything is done; returns what stops it. */
  on(listener: (event: PracticeEvent) => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  private tell(by: string, event: Unsigned<PracticeEvent>): void {
    for (const listener of [...this.listeners]) listener({ ...event, by });
  }

  // ── Ids and times ─────────────────────────────────────────────────────────

  private newId = () => `${PRACTICE_ID}${++this.made}`;

  /** When a row is made: now, or on the day given to `asOf`. Never twice the same, so order holds. */
  private stamp(): string {
    const base = this.madeOn ? new Date(`${this.madeOn}T00:00:00`) : new Date();
    return new Date(base.getTime() + this.made).toISOString();
  }

  /** Does something as if it were `day`: only the time rows are made changes, not the rules. */
  asOf<T>(day: string, work: () => T): T {
    this.madeOn = day;
    try {
      return work();
    } finally {
      this.madeOn = null;
    }
  }

  private row<T>(fields: T): T & { id: string; created_at: string; updated_at: string } {
    const id = this.newId();
    const at = this.stamp();
    return { ...fields, id, created_at: at, updated_at: at };
  }

  /** Runs `work`, putting everything back when it is refused halfway. */
  private allOrNothing<T>(work: () => T): T {
    const before = JSON.stringify(this.data);
    try {
      return work();
    } catch (err) {
      this.data = JSON.parse(before);
      throw err;
    }
  }

  // ── Members, seasons, the challenge ───────────────────────────────────────

  addMember(fields: Pick<User, 'display_name' | 'avatar_color'> & { role?: User['role'] }): User {
    const row: User = {
      id: this.newId(),
      group_id: this.data.group.id,
      phone: null,
      sort_order: this.data.members.length,
      last_active_at: null,
      created_at: this.stamp(),
      push_reminders_enabled: true,
      reminder_hour: this.data.notifications.reminder_hour,
      role: 'member',
      ...fields,
    };
    this.data.members.push(row);
    return row;
  }

  get me(): User {
    return this.data.members.find((m) => m.id === this.meId)!;
  }

  addSeason(season: Omit<Season, 'id'>): Season {
    const row = { id: this.newId(), ...season };
    this.data.seasons.push(row);
    return row;
  }

  setChallenge(challenge: Omit<ChallengeRow, 'id'> | null): void {
    this.data.challenge = challenge && { id: this.newId(), ...challenge };
  }

  // ── Goal types and units ──────────────────────────────────────────────────

  private typeOf = (id: string | null): TypeRow | undefined => this.data.types.find((t) => t.id === id);

  /** Waiting for an admin, or approved at once when `by` is one. */
  private proposal(by: string) {
    const admin = this.data.members.find((m) => m.id === by)?.role === 'admin';
    const status: ApprovalState = admin ? 'approved' : 'pending';
    return { status, proposed_by: by, decided_by: null, decided_at: null, note: null };
  }

  proposeType(by: string, input: ProposeGoalTypeInput): TypeRow {
    if (this.data.types.some((t) => t.status !== 'rejected' && sameName(t.name, input.name.trim()))) {
      throw new Refusal(409, 'A goal type with that name already exists');
    }
    const units = input.units.map((unit, i): UnitRow => ({
      id: this.newId(),
      name: unit.name.trim(),
      to_base: i === 0 ? 1 : (unit.to_base ?? null),
      is_main: i === 0,
      sort_order: i,
      ...this.proposal(by),
    }));
    if (units.length === 0) throw new Refusal(400, 'A goal type needs a unit');
    if (units.some((u) => u.to_base === null)) throw new Refusal(400, 'Every unit but the first needs a rate (to_base)');
    if (new Set(units.map((u) => u.name.toLowerCase())).size < units.length) throw new Refusal(400, 'Unit names must be unique');
    const type: TypeRow = {
      id: this.newId(),
      name: input.name.trim(),
      icon: input.icon,
      goal_type: input.goal_type,
      sort_order: this.data.types.length,
      units,
      ...this.proposal(by),
    };
    this.data.types.push(type);
    this.tell(by, { type: 'type-proposed', id: type.id, name: type.name });
    return type;
  }

  proposeUnit(by: string, typeId: string, input: { name: string; to_base?: number }): UnitRow {
    const type = has(this.data.types.find((t) => t.id === typeId && t.status === 'approved'), 'Goal type not found');
    if (type.units.some((u) => u.status !== 'rejected' && sameName(u.name, input.name.trim()))) {
      throw new Refusal(409, 'That unit already exists on this goal type');
    }
    if (!input.to_base) throw new Refusal(400, 'to_base is required: how many main units one of these is');
    const unit: UnitRow = {
      id: this.newId(),
      name: input.name.trim(),
      to_base: input.to_base,
      is_main: false,
      sort_order: type.units.length,
      ...this.proposal(by),
    };
    type.units.push(unit);
    this.tell(by, { type: 'unit-proposed', id: unit.id, name: unit.name });
    return unit;
  }

  /** The types and units waiting for an admin, oldest first. */
  waiting(): { id: string; name: string }[] {
    return this.data.types
      .flatMap((t): (TypeRow | UnitRow)[] => (t.status === 'pending' ? [t] : t.units.filter((u) => u.status === 'pending')))
      .map(({ id, name }) => ({ id, name }));
  }

  /**
   * The family's admin approves or refuses a proposed type or unit (`id`, or everything waiting),
   * and the goals waiting on it follow.
   */
  decide({ id, approved, note }: { id?: string; approved: boolean; note?: string }): void {
    const admin = this.data.members.find((m) => m.role === 'admin')!;
    for (const one of this.waiting().filter((w) => id === undefined || w.id === id)) {
      const type = this.data.types.find((t) => t.id === one.id || t.units.some((u) => u.id === one.id))!;
      const whole = type.id === one.id;
      const units = type.units.filter((u) => u.status === 'pending' && (whole || u.id === one.id));
      for (const row of whole ? [type, ...units] : units) {
        Object.assign(row, {
          status: approved ? 'approved' : 'rejected',
          decided_by: admin.id,
          decided_at: this.stamp(),
          note: (!approved && note) || null,
        });
        // The next one proposed in its place can then be the main unit
        if (!approved && 'is_main' in row) row.is_main = false;
      }
      for (const goal of this.data.goals) {
        const waits = goal.category_id === type.id && goal.status === 'pending';
        if (waits && (whole || sameName(goal.unit, one.name))) goal.status = approved ? 'active' : 'rejected';
      }
      this.tell(admin.id, { type: 'proposal-decided', id: one.id, approved });
    }
  }

  // ── Goals ─────────────────────────────────────────────────────────────────

  private goalOf = (by: string, id: string): GoalRow =>
    has(this.data.goals.find((g) => g.id === id && g.user_id === by), 'Goal not found');

  private insertGoal(by: string, input: Omit<CreateGoalInput, 'user_id'>): GoalRow {
    const goal: GoalRow = this.row(newGoal(this.data, by, input));
    this.data.goals.push(goal);
    return goal;
  }

  createGoal(by: string, input: Omit<CreateGoalInput, 'user_id'>): GoalRow {
    const goal = this.insertGoal(by, input);
    this.tell(by, { type: 'goal-created', goal });
    return goal;
  }

  updateGoal(by: string, id: string, fields: Partial<CreateGoalInput>): GoalRow {
    const goal = this.goalOf(by, id);
    Object.assign(goal, changedGoal(this.data, goal, fields), { updated_at: this.stamp() });
    // Changes logged before the first reading count from the start value
    this.rebuildReadings(goal);
    this.tell(by, { type: 'goal-updated', goal });
    return goal;
  }

  /** Its entries and cheers go with it. */
  deleteGoal(by: string, id: string): void {
    const goal = this.goalOf(by, id);
    this.data.goals = this.data.goals.filter((g) => g !== goal);
    this.data.entries = this.data.entries.filter((e) => e.goal_id !== id);
    this.data.cheers = this.data.cheers.filter((c) => c.goal_id !== id);
    this.tell(by, { type: 'goal-deleted', goal });
  }

  /** A one-month goal of `by` in the month: only these are carried over or copied. */
  private monthGoals = (by: string, periodKey: string): GoalRow[] =>
    this.data.goals.filter(
      (g) => g.user_id === by && g.season_id === null && isMonthGoal(g) && g.period_key === periodKey,
    );

  private stillUsable(goal: GoalRow): boolean {
    const type = this.typeOf(goal.category_id);
    return goal.status === 'active' && type?.status === 'approved' && approvedUnits(type).some((u) => sameName(u.name, goal.unit));
  }

  /** `goal` again in another month: its slider and weekdays stay, and its big goal while that is open. */
  private again(goal: GoalRow, periodKey: string, over: Partial<CreateGoalInput> = {}): GoalRow {
    const open = this.data.bigGoals.some((b) => b.id === goal.big_goal_id && b.achieved_on === null);
    const { category_id, title, target_value, unit, frequency_type, start_value } = goal;
    return this.insertGoal(goal.user_id, {
      category_id, title, target_value, unit, frequency_type, start_value,
      period_key: periodKey,
      schedule: carriedSchedule(goal.schedule),
      big_goal_id: open ? goal.big_goal_id : null,
      ...over,
    });
  }

  /** The New month screen: last month's goals become this month's, all or none. */
  carryOver(by: string, picks: CarryOverPick[]): GoalRow[] {
    const thisMonth = localToday().slice(0, 7);
    const last = this.monthGoals(by, previousPeriodKey(thisMonth));
    const goals = this.allOrNothing(() => {
      const sources = picks.map((p) => has(last.find((g) => g.id === p.from_goal_id), 'Goal not found'));
      if (!sources.every((g) => this.stillUsable(g))) throw new Refusal(400, "A goal's type or unit is no longer approved");
      const taken = this.monthGoals(by, thisMonth).find((g) => sources.some((s) => s.category_id === g.category_id));
      if (taken) throw new Refusal(409, `You already have a ${this.typeOf(taken.category_id)?.name} goal this month`);
      return sources.map((goal, i) => {
        // A reading carries on from where last month's ended
        const reading = entriesOf(this.data, goal.id).pop()?.value ?? goal.start_value;
        return this.again(goal, thisMonth, {
          target_value: picks[i].target_value,
          start_value: goal.goal_type === 'measurement' ? reading : null,
        });
      });
    });
    this.tell(by, { type: 'goals-carried-over', goals });
    return goals;
  }

  /** Copies a month's goals into another as they are; answers how many. */
  copyMonth(by: string, from: string, to: string): number {
    const goals = this.monthGoals(by, from).filter((g) => this.stillUsable(g)).map((g) => this.again(g, to));
    this.tell(by, { type: 'goals-carried-over', goals });
    return goals.length;
  }

  // ── Entries ───────────────────────────────────────────────────────────────

  /** Works the readings of a goal logged as changes out again. */
  private rebuildReadings(goal: GoalRow): void {
    const entries = entriesOf(this.data, goal.id);
    if (!entries.some((e) => e.is_change)) return;
    const type = this.typeOf(goal.category_id);
    chainReadings({ start_value: goal.start_value, unit: goal.unit, units: type ? approvedUnits(type) : [] }, entries).forEach(
      ({ value }, i) => {
        entries[i].value = value;
      },
    );
  }

  private checkEntry(goal: GoalRow, day: string | undefined, unit: string | null | undefined): void {
    if (day !== undefined && (day < goal.start_date || day > goal.end_date)) {
      throw new Refusal(400, OUTSIDE_GOAL_DATES.message, OUTSIDE_GOAL_DATES);
    }
    if (unit && !canLogInUnit(this.typeOf(goal.category_id), goal.unit, unit)) {
      throw new Refusal(400, 'Unit cannot be converted for this goal type');
    }
  }

  log(by: string, input: CreateProgressInput): ProgressEntry {
    const goal = this.goalOf(by, input.goal_id);
    if (goal.status !== 'active') throw new Refusal(409, 'goal_not_active');
    const { value, change } = input;
    if ((value === undefined) === (change === undefined)) throw new Refusal(400, 'Give a value or a change');
    if (change !== undefined && (goal.goal_type !== 'measurement' || goal.start_value === null)) {
      throw new Refusal(400, 'Only a latest reading goal with a start value takes a change');
    }
    if (change === 0) throw new Refusal(400, 'A change cannot be 0');
    this.checkEntry(goal, input.logged_for, input.logged_unit);
    const amount = change ?? input.logged_value;
    const entry: ProgressEntry = this.row({
      goal_id: goal.id,
      value: round4(value ?? goal.start_value!), // a change's reading is worked out below
      logged_for: input.logged_for,
      note: input.note ?? null,
      logged_unit: input.logged_unit ?? (change === undefined ? null : goal.unit),
      logged_value: amount === undefined ? null : round2(amount),
      is_change: change !== undefined,
    });
    this.data.entries.push(entry);
    this.rebuildReadings(goal);
    this.tell(by, { type: 'logged', goal, entry });
    return entry;
  }

  /** Logs `amount` of any of the type's units, as the log sheet would send it. */
  logAmount(by: string, goalId: string, day: string, amount: number, unit?: string, note?: string): ProgressEntry {
    const goal = this.goalOf(by, goalId);
    const type = this.typeOf(goal.category_id);
    const units = type ? approvedUnits(type) : [];
    const other = unit !== undefined && !sameName(unit, goal.unit);
    const value = other ? (toMainUnit(amount, unit, units) ?? 0) / (toMainUnit(1, goal.unit, units) ?? 1) : amount;
    return this.log(by, {
      goal_id: goalId,
      value,
      logged_for: day,
      ...(note && { note }),
      ...(other && { logged_unit: unit, logged_value: amount }),
    });
  }

  private entryOf(by: string, id: string): { entry: ProgressEntry; goal: GoalRow } {
    const entry = this.data.entries.find((e) => e.id === id);
    const goal = this.data.goals.find((g) => g.id === entry?.goal_id && g.user_id === by);
    return { entry: has(goal && entry, 'Progress entry not found'), goal: goal! };
  }

  /** An entry stays what it was logged as: a change is edited with `change`, anything else with `value`. */
  editEntry(by: string, id: string, fields: UpdateProgressInput): ProgressEntry {
    const { entry, goal } = this.entryOf(by, id);
    const { value, change, logged_for, note, logged_unit, logged_value } = fields;
    if (Object.values(fields).every((v) => v === undefined)) throw new Refusal(400, 'No fields to update');
    if (!entry.is_change && change !== undefined) throw new Refusal(400, 'This entry is not a change');
    if (entry.is_change && (value !== undefined || logged_value !== undefined || logged_unit === null)) {
      throw new Refusal(400, 'This entry is a change: edit it with change and logged_unit');
    }
    if (change === 0) throw new Refusal(400, 'A change cannot be 0');
    this.checkEntry(goal, logged_for === entry.logged_for ? undefined : logged_for, logged_unit);
    const amount = change ?? logged_value;
    Object.assign(entry, {
      ...(value !== undefined && { value: round4(value) }),
      ...(logged_for !== undefined && { logged_for }),
      ...(note !== undefined && { note }),
      ...(logged_unit !== undefined && { logged_unit }),
      ...(amount !== undefined && { logged_value: amount && round2(amount) }),
      updated_at: this.stamp(),
    });
    this.rebuildReadings(goal);
    this.tell(by, { type: 'entry-edited', goal, entry });
    return entry;
  }

  deleteEntry(by: string, id: string): void {
    const { entry, goal } = this.entryOf(by, id);
    this.data.entries = this.data.entries.filter((e) => e !== entry);
    this.rebuildReadings(goal);
    this.tell(by, { type: 'entry-deleted', goal, entry });
  }

  // ── Close-outs and cheers ─────────────────────────────────────────────────

  closeOut(by: string, day: string): void {
    if (day > localToday()) throw new Refusal(400, 'Cannot mark a future date as complete');
    if (!this.data.closeOuts.some((c) => c.user_id === by && c.day === day)) this.data.closeOuts.push({ user_id: by, day });
    this.tell(by, { type: 'day-closed', day });
  }

  reopen(by: string, day: string): void {
    this.data.closeOuts = this.data.closeOuts.filter((c) => c.user_id !== by || c.day !== day);
    this.tell(by, { type: 'day-reopened', day });
  }

  /** Who cheered the goal that day, after `by` does. */
  cheer(by: string, goalId: string, day: string): string[] {
    const goal = has(this.data.goals.find((g) => g.id === goalId), 'Goal not found');
    if (goal.user_id === by) throw new Refusal(400, 'Cannot like your own goal');
    if (!this.cheersOn(goalId, day).includes(by)) this.data.cheers.push({ goal_id: goalId, day, user_id: by });
    this.tell(by, { type: 'cheered', goal, day });
    return this.cheersOn(goalId, day);
  }

  uncheer(by: string, goalId: string, day: string): string[] {
    const goal = has(this.data.goals.find((g) => g.id === goalId), 'Goal not found');
    this.data.cheers = this.data.cheers.filter((c) => c.goal_id !== goalId || c.day !== day || c.user_id !== by);
    this.tell(by, { type: 'uncheered', goal, day });
    return this.cheersOn(goalId, day);
  }

  cheersOn = (goalId: string, day: string): string[] =>
    this.data.cheers.filter((c) => c.goal_id === goalId && c.day === day).map((c) => c.user_id);

  // ── Big goals ─────────────────────────────────────────────────────────────

  private bigGoalOf = (by: string, id: string): BigGoalRow =>
    has(this.data.bigGoals.find((b) => b.id === id && b.user_id === by), 'Big goal not found');

  private checkBigGoalLimit(by: string): void {
    if (this.data.bigGoals.filter((b) => b.user_id === by && b.achieved_on === null).length >= MAX_OPEN_BIG_GOALS) {
      throw new Refusal(409, `You can have up to ${MAX_OPEN_BIG_GOALS} big goals at once. Mark one achieved or delete it first.`);
    }
  }

  /** A big goal and its smaller goals, all or none. */
  createBigGoal(by: string, { goals = [], ...fields }: CreateBigGoalInput): BigGoalRow {
    this.checkBigGoalLimit(by);
    if (!fields.title.trim()) throw new Refusal(400, 'A big goal needs a name');
    const bigGoal = { id: this.newId(), user_id: by, achieved_on: null, ...fields, note: fields.note || null };
    this.allOrNothing(() => {
      this.data.bigGoals.push(bigGoal);
      for (const goal of goals) this.insertGoal(by, { ...goal, big_goal_id: bigGoal.id });
    });
    this.tell(by, { type: 'big-goal-created', bigGoal });
    return bigGoal;
  }

  updateBigGoal(by: string, id: string, fields: UpdateBigGoalInput): BigGoalRow {
    const bigGoal = this.bigGoalOf(by, id);
    if (fields.achieved_on && fields.achieved_on > localToday()) {
      throw new Refusal(400, 'The day it was achieved cannot be in the future');
    }
    if (fields.achieved_on === null && bigGoal.achieved_on) this.checkBigGoalLimit(by);
    const sent = Object.entries(fields).filter(([, value]) => value !== undefined);
    Object.assign(bigGoal, Object.fromEntries(sent), 'note' in fields && { note: fields.note || null });
    this.tell(by, { type: 'big-goal-updated', bigGoal });
    return bigGoal;
  }

  /** Its smaller goals stay. */
  deleteBigGoal(by: string, id: string): void {
    const bigGoal = this.bigGoalOf(by, id);
    this.data.bigGoals = this.data.bigGoals.filter((b) => b !== bigGoal);
    for (const goal of this.data.goals) if (goal.big_goal_id === id) goal.big_goal_id = null;
    this.tell(by, { type: 'big-goal-deleted', bigGoal });
  }

  // ── The member's notifications ────────────────────────────────────────────

  updateNotifications(patch: NotificationPreferencesPatch): NotificationPreferences {
    const { channels, ...rest } = patch;
    const prefs = Object.assign(this.data.notifications, rest);
    for (const [category, change] of Object.entries(channels ?? {})) {
      Object.assign(prefs.channels[category as UserCategory], change);
    }
    // These two are also on the profile
    const { push_reminders_enabled, reminder_hour } = prefs;
    Object.assign(this.me, { push_reminders_enabled, reminder_hour });
    this.tell(this.meId, { type: 'notifications-changed', patch });
    return prefs;
  }

  sendTest(): void {
    this.tell(this.meId, { type: 'test-notification-sent' });
  }

  /** The member's profile was opened, as on every load of the app. */
  touch(): void {
    this.me.last_active_at = new Date().toISOString();
  }
}

