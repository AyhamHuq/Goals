import type { PoolClient } from 'pg';
import { pool } from '../db/pool';
import { inTransaction } from '../db/transaction';
import { isUuid } from './accessService';
import { appToday } from './appClock';
import { categoryUnitsJson, parseUnits } from './categoryUnits';
import type { ApprovalStatus, CategoryUnit, GoalStatus, GoalType, MemberContext } from '../types';

/*
 * Goal types are categories plus their units. A member can propose a new type, or a new unit on
 * an approved type; a group admin approves (optionally fixing name, icon and rates) or rejects it.
 * Admins' own proposals are approved on the spot. The mechanics copy join requests in
 * groupService: a status column, decided_by / decided_at, transactions with SELECT ... FOR UPDATE
 * and discriminated-union results that the routes map to 404 / 409.
 */

const UNIQUE_VIOLATION = '23505';

type Queryable = Pick<PoolClient, 'query'>;

function errorCode(err: unknown): string | undefined {
  return (err as { code?: string }).code;
}

function errorConstraint(err: unknown): string | undefined {
  return (err as { constraint?: string }).constraint;
}

export interface PersonRef {
  id: string;
  display_name: string;
}

export interface GoalTypeSummary {
  id: string;
  name: string;
  icon: string | null;
  sort_order: number;
  goal_type: GoalType;
  units: CategoryUnit[];
  goals_this_month: number;
}

export interface WaitingGoal {
  id: string;
  title: string;
  unit: string;
  target_value: number;
  owner: PersonRef;
}

export interface TypeRequest {
  id: string;
  name: string;
  icon: string | null;
  goal_type: GoalType;
  units: CategoryUnit[];
  proposed_by: PersonRef | null;
  created_at: Date;
  waiting_goals: WaitingGoal[];
  similar: { id: string; name: string; units: string[] }[];
}

export interface UnitRequest {
  id: string;
  name: string;
  to_base: number | null;
  category: { id: string; name: string; icon: string | null; units: CategoryUnit[] };
  proposed_by: PersonRef | null;
  created_at: Date;
  waiting_goals: WaitingGoal[];
}

export interface RateEdit {
  id: string;
  to_base: number;
}

export interface NewUnit {
  name: string;
  to_base: number;
}

/** What an admin may change while approving a type, or afterwards. Unit names are never edited. */
export interface TypeEdits {
  name?: string;
  icon?: string;
  /** Only while approving: an approved type keeps its tracking kind. */
  goal_type?: GoalType;
  units?: RateEdit[];
  add_units?: NewUnit[];
}

// ── Listing the approved types ─────────────────────────────────────────────

const SUMMARY_COLUMNS = `c.id, c.name, c.icon, c.sort_order, c.goal_type, c.status,
       ${categoryUnitsJson('c.id')} AS units,
       (SELECT COUNT(*)::int FROM goals g
        WHERE g.category_id = c.id AND g.start_date < $2::date + INTERVAL '1 month'
          AND g.end_date >= $2::date AND NOT g.is_archived
          AND g.status = 'active') AS goals_this_month`;

interface SummaryRow {
  id: string;
  name: string;
  icon: string | null;
  sort_order: number;
  goal_type: GoalType;
  status?: ApprovalStatus;
  units: unknown;
  goals_this_month: number | string;
}

function toSummary(row: SummaryRow): GoalTypeSummary {
  return {
    id: row.id,
    name: row.name,
    icon: row.icon,
    sort_order: row.sort_order,
    goal_type: row.goal_type,
    units: parseUnits(row.units),
    goals_this_month: Number(row.goals_this_month),
  };
}

/** My group's approved types with their approved units and this month's active goal count. */
export async function listGoalTypes(
  groupId: string,
  periodKey: string,
): Promise<GoalTypeSummary[]> {
  const { rows } = await pool.query<SummaryRow>(
    `SELECT ${SUMMARY_COLUMNS}
     FROM categories c
     WHERE c.group_id = $1 AND c.status = 'approved'
     ORDER BY c.sort_order ASC, c.created_at ASC`,
    [groupId, `${periodKey}-01`],
  );
  return rows.map(toSummary);
}

async function summaryOf(client: Queryable, categoryId: string): Promise<GoalTypeSummary> {
  const { rows } = await client.query<SummaryRow>(
    `SELECT ${SUMMARY_COLUMNS} FROM categories c WHERE c.id = $1`,
    [categoryId, `${appToday().slice(0, 7)}-01`],
  );
  return toSummary(rows[0]);
}

async function adminIdsOf(client: Queryable, groupId: string): Promise<string[]> {
  const { rows } = await client.query<{ id: string }>(
    "SELECT id FROM users WHERE group_id = $1 AND role = 'admin'",
    [groupId],
  );
  return rows.map((r) => r.id);
}

async function displayNameOf(client: Queryable, userId: string): Promise<string> {
  const { rows } = await client.query<{ display_name: string }>(
    'SELECT display_name FROM users WHERE id = $1',
    [userId],
  );
  return rows[0]?.display_name ?? 'Someone';
}

// ── Proposing ──────────────────────────────────────────────────────────────

export interface ProposeTypeInput {
  name: string;
  icon: string;
  goal_type: GoalType;
  /** `units[0]` is the main unit: its rate is ignored and stored as 1. */
  units: { name: string; to_base?: number }[];
}

export type ProposeTypeResult =
  | {
      status: 'ok';
      category: GoalTypeSummary & { status: ApprovalStatus };
      /** Who to notify: every admin when a member proposes, nobody when an admin does. */
      admin_ids: string[];
      proposer_name: string;
    }
  | { status: 'duplicate' };

/** Proposes a new type with its units. Approved at once for an admin, pending for a member. */
export async function proposeGoalType(
  member: MemberContext,
  input: ProposeTypeInput,
): Promise<ProposeTypeResult> {
  const status: ApprovalStatus = member.role === 'admin' ? 'approved' : 'pending';
  try {
    return await inTransaction(async (client): Promise<ProposeTypeResult> => {
      const { rows } = await client.query<{
        id: string;
        name: string;
        icon: string | null;
        sort_order: number;
        goal_type: GoalType;
      }>(
        `INSERT INTO categories (group_id, name, icon, goal_type, sort_order, status, proposed_by)
         VALUES ($1, $2, $3, $4,
                 (SELECT COALESCE(MAX(sort_order), -1) + 1 FROM categories WHERE group_id = $1),
                 $5, $6)
         RETURNING id, name, icon, sort_order, goal_type`,
        [member.group_id, input.name, input.icon, input.goal_type, status, member.id],
      );
      const category = rows[0];

      const units: CategoryUnit[] = [];
      for (let i = 0; i < input.units.length; i++) {
        const isMain = i === 0;
        const { rows: inserted } = await client.query(
          `INSERT INTO category_units (category_id, name, to_base, is_main, sort_order, status, proposed_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           RETURNING id, name, to_base, is_main, sort_order`,
          [
            category.id,
            input.units[i].name,
            isMain ? 1 : input.units[i].to_base,
            isMain,
            i,
            status,
            member.id,
          ],
        );
        units.push(...parseUnits(inserted));
      }

      const pending = status === 'pending';
      return {
        status: 'ok',
        category: { ...category, units, goals_this_month: 0, status },
        admin_ids: pending ? await adminIdsOf(client, member.group_id) : [],
        proposer_name: pending ? await displayNameOf(client, member.id) : '',
      };
    });
  } catch (err) {
    if (errorCode(err) === UNIQUE_VIOLATION) return { status: 'duplicate' };
    throw err;
  }
}

export type ProposeUnitResult =
  | {
      status: 'ok';
      unit: CategoryUnit;
      unit_status: ApprovalStatus;
      category_name: string;
      admin_ids: string[];
      proposer_name: string;
    }
  | { status: 'not_found' }
  | { status: 'duplicate' }
  | { status: 'rate_required' };

/**
 * Proposes a new unit on an approved type of my group. `to_base` is how many main units one of
 * these is; it may be left out only when the type has no unit yet, which makes this its main unit.
 */
export async function proposeUnit(
  member: MemberContext,
  categoryId: string,
  input: { name: string; to_base?: number },
): Promise<ProposeUnitResult> {
  if (!isUuid(categoryId)) return { status: 'not_found' };
  const status: ApprovalStatus = member.role === 'admin' ? 'approved' : 'pending';

  try {
    return await inTransaction(async (client): Promise<ProposeUnitResult> => {
      // Locking the type serialises two people adding the first unit at once
      const { rows: types } = await client.query<{ id: string; name: string }>(
        `SELECT id, name FROM categories
         WHERE id = $1 AND group_id = $2 AND status = 'approved' FOR UPDATE`,
        [categoryId, member.group_id],
      );
      if (types.length === 0) return { status: 'not_found' };

      const { rows: counts } = await client.query<{
        total: number | string;
        max_sort: number | string;
      }>(
        `SELECT COUNT(*) FILTER (WHERE status <> 'rejected')::int AS total,
                COALESCE(MAX(sort_order), -1) AS max_sort
         FROM category_units WHERE category_id = $1`,
        [categoryId],
      );
      const isMain = Number(counts[0].total) === 0;
      if (!isMain && input.to_base === undefined) return { status: 'rate_required' };

      const { rows } = await client.query(
        `INSERT INTO category_units (category_id, name, to_base, is_main, sort_order, status, proposed_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id, name, to_base, is_main, sort_order`,
        [
          categoryId,
          input.name,
          isMain ? 1 : input.to_base,
          isMain,
          Number(counts[0].max_sort) + 1,
          status,
          member.id,
        ],
      );

      const pending = status === 'pending';
      return {
        status: 'ok',
        unit: parseUnits(rows)[0],
        unit_status: status,
        category_name: types[0].name,
        admin_ids: pending ? await adminIdsOf(client, member.group_id) : [],
        proposer_name: pending ? await displayNameOf(client, member.id) : '',
      };
    });
  } catch (err) {
    if (errorCode(err) === UNIQUE_VIOLATION) return { status: 'duplicate' };
    throw err;
  }
}

// ── The admin's inbox ──────────────────────────────────────────────────────

const STOP_WORDS_MAX_LENGTH = 2;

function nameWords(name: string): Set<string> {
  return new Set(
    name
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length > STOP_WORDS_MAX_LENGTH),
  );
}

interface WaitingGoalRow {
  id: string;
  title: string;
  unit: string;
  target_value: string | number;
  category_id: string;
  owner_id: string;
  owner_name: string;
}

function toWaitingGoal(row: WaitingGoalRow): WaitingGoal {
  return {
    id: row.id,
    title: row.title,
    unit: row.unit,
    target_value: Number(row.target_value),
    owner: { id: row.owner_id, display_name: row.owner_name },
  };
}

function personOf(id: string | null, name: string | null): PersonRef | null {
  return id && name ? { id, display_name: name } : null;
}

/**
 * Pending types and units of my group, oldest first. Each carries who proposed it and the goals
 * waiting on it; a type also lists approved types that look similar (a shared unit name or name
 * word), so the admin can steer the member there instead.
 */
export async function listRequests(
  groupId: string,
): Promise<{ types: TypeRequest[]; units: UnitRequest[] }> {
  const { rows: typeRows } = await pool.query(
    `SELECT c.id, c.name, c.icon, c.goal_type, c.created_at, c.proposed_by,
            u.display_name AS proposer_name,
            ${categoryUnitsJson('c.id', 'all')} AS units
     FROM categories c
     LEFT JOIN users u ON u.id = c.proposed_by
     WHERE c.group_id = $1 AND c.status = 'pending'
     ORDER BY c.created_at ASC`,
    [groupId],
  );
  // A unit of a type that is itself under review is decided together with its type
  const { rows: unitRows } = await pool.query(
    `SELECT cu.id, cu.name, cu.to_base, cu.created_at, cu.proposed_by,
            u.display_name AS proposer_name,
            c.id AS cat_id, c.name AS cat_name, c.icon AS cat_icon,
            ${categoryUnitsJson('c.id')} AS cat_units
     FROM category_units cu
     JOIN categories c ON c.id = cu.category_id
     LEFT JOIN users u ON u.id = cu.proposed_by
     WHERE c.group_id = $1 AND cu.status = 'pending' AND c.status = 'approved'
     ORDER BY cu.created_at ASC`,
    [groupId],
  );
  const { rows: goalRows } = await pool.query<WaitingGoalRow>(
    `SELECT g.id, g.title, g.unit, g.target_value, g.category_id,
            o.id AS owner_id, o.display_name AS owner_name
     FROM goals g
     JOIN users o ON o.id = g.user_id
     JOIN categories c ON c.id = g.category_id
     WHERE c.group_id = $1 AND g.status = 'pending'
     ORDER BY g.created_at ASC`,
    [groupId],
  );

  let approved: { id: string; name: string; unit_names: string[] }[] = [];
  if (typeRows.length > 0) {
    const result = await pool.query<{ id: string; name: string; unit_names: string[] }>(
      `SELECT c.id, c.name,
              COALESCE((SELECT array_agg(cu.name ORDER BY cu.sort_order, cu.created_at)
                        FROM category_units cu
                        WHERE cu.category_id = c.id AND cu.status = 'approved'), '{}') AS unit_names
       FROM categories c
       WHERE c.group_id = $1 AND c.status = 'approved'
       ORDER BY c.sort_order ASC, c.created_at ASC`,
      [groupId],
    );
    approved = result.rows;
  }

  const goalsOfType = (categoryId: string) => goalRows.filter((g) => g.category_id === categoryId);

  const types: TypeRequest[] = typeRows.map((row) => {
    const units = parseUnits(row.units);
    const unitNames = new Set(units.map((u) => u.name.toLowerCase()));
    const words = nameWords(row.name);
    const similar = approved
      .filter(
        (c) =>
          c.unit_names.some((n) => unitNames.has(n.toLowerCase())) ||
          [...nameWords(c.name)].some((w) => words.has(w)),
      )
      .map((c) => ({ id: c.id, name: c.name, units: c.unit_names }));
    return {
      id: row.id,
      name: row.name,
      icon: row.icon,
      goal_type: row.goal_type,
      units,
      proposed_by: personOf(row.proposed_by, row.proposer_name),
      created_at: row.created_at,
      waiting_goals: goalsOfType(row.id).map(toWaitingGoal),
      similar,
    };
  });

  const units: UnitRequest[] = unitRows.map((row) => ({
    id: row.id,
    name: row.name,
    to_base: row.to_base == null ? null : Number(row.to_base),
    category: {
      id: row.cat_id,
      name: row.cat_name,
      icon: row.cat_icon,
      units: parseUnits(row.cat_units),
    },
    proposed_by: personOf(row.proposed_by, row.proposer_name),
    created_at: row.created_at,
    waiting_goals: goalsOfType(row.cat_id)
      .filter((g) => g.unit.toLowerCase() === String(row.name).toLowerCase())
      .map(toWaitingGoal),
  }));

  return { types, units };
}

// ── Editing (shared by approving a type and the admin's Edit) ──────────────

export type EditResult =
  | { status: 'ok' }
  | { status: 'invalid_unit'; message: string }
  | { status: 'name_taken'; what: 'type' | 'unit' };

/**
 * Applies the admin's edits to a type inside the caller's transaction: validates the rate edits,
 * updates the type row (`decidedBy` also approves it), updates rates and adds units. Throws on a
 * unique violation, so that the caller's transaction rolls back (see `nameTaken`).
 */
async function applyEdits(
  client: Queryable,
  categoryId: string,
  edits: TypeEdits,
  admin: MemberContext,
  approving: boolean,
): Promise<EditResult> {
  const { rows: existing } = await client.query<{ id: string; is_main: boolean }>(
    `SELECT id, is_main FROM category_units WHERE category_id = $1 AND status <> 'rejected'`,
    [categoryId],
  );

  // Validate everything before changing anything
  const rateEdits: RateEdit[] = [];
  for (const edit of edits.units ?? []) {
    const unit = existing.find((u) => u.id === edit.id);
    if (!unit) return { status: 'invalid_unit', message: 'Unknown unit for this goal type' };
    if (unit.is_main) {
      if (edit.to_base !== 1)
        return { status: 'invalid_unit', message: "The main unit's rate is always 1" };
      continue; // "1 = 1" is not an edit
    }
    rateEdits.push(edit);
  }

  if (approving) {
    await client.query(
      `UPDATE categories SET name = COALESCE($2, name), icon = COALESCE($3, icon),
         goal_type = COALESCE($4, goal_type), status = 'approved', decided_by = $5, decided_at = NOW()
       WHERE id = $1`,
      [categoryId, edits.name ?? null, edits.icon ?? null, edits.goal_type ?? null, admin.id],
    );
  } else {
    await client.query(
      `UPDATE categories SET name = COALESCE($2, name), icon = COALESCE($3, icon),
         goal_type = COALESCE($4, goal_type)
       WHERE id = $1`,
      [categoryId, edits.name ?? null, edits.icon ?? null, null],
    );
  }

  for (const edit of rateEdits) {
    await client.query(
      'UPDATE category_units SET to_base = $3 WHERE id = $1 AND category_id = $2',
      [edit.id, categoryId, edit.to_base],
    );
  }

  let hasUnits = existing.length > 0;
  for (const added of edits.add_units ?? []) {
    const isMain = !hasUnits; // the first unit of a type without any is its main unit
    hasUnits = true;
    await client.query(
      `INSERT INTO category_units (category_id, name, to_base, is_main, sort_order, status, proposed_by)
       VALUES ($1, $2, $3, $4,
               (SELECT COALESCE(MAX(sort_order), -1) + 1 FROM category_units WHERE category_id = $1),
               'approved', $5)`,
      [categoryId, added.name, isMain ? 1 : added.to_base, isMain, admin.id],
    );
  }
  return { status: 'ok' };
}

/** Which name collided, from the constraint a unique violation names. */
function nameTaken(err: unknown): { status: 'name_taken'; what: 'type' | 'unit' } | null {
  if (errorCode(err) !== UNIQUE_VIOLATION) return null;
  return {
    status: 'name_taken',
    what: errorConstraint(err) === 'category_units_name_idx' ? 'unit' : 'type',
  };
}

interface LockedType {
  id: string;
  name: string;
  status: ApprovalStatus;
  proposed_by: string | null;
}

async function lockType(
  client: Queryable,
  admin: MemberContext,
  categoryId: string,
): Promise<LockedType | null> {
  const { rows } = await client.query<LockedType>(
    `SELECT id, name, status, proposed_by FROM categories
     WHERE id = $1 AND group_id = $2 FOR UPDATE`,
    [categoryId, admin.group_id],
  );
  return rows[0] ?? null;
}

export type ApproveTypeResult =
  | { status: 'ok'; category: GoalTypeSummary; name: string; proposer_id: string | null }
  | { status: 'not_found' | 'not_pending' }
  | { status: 'invalid_unit'; message: string }
  | { status: 'name_taken'; what: 'type' | 'unit' };

/**
 * Approves a pending type with its units, optionally with the admin's edits, and activates the
 * goals waiting on it (they take the type's final goal_type).
 */
export async function approveGoalType(
  admin: MemberContext,
  categoryId: string,
  edits: TypeEdits,
): Promise<ApproveTypeResult> {
  if (!isUuid(categoryId)) return { status: 'not_found' };
  try {
    return await inTransaction(async (client): Promise<ApproveTypeResult> => {
      const type = await lockType(client, admin, categoryId);
      if (!type) return { status: 'not_found' };
      if (type.status !== 'pending') return { status: 'not_pending' };

      const edited = await applyEdits(client, categoryId, edits, admin, true);
      if (edited.status !== 'ok') return edited;

      await client.query(
        `UPDATE category_units SET status = 'approved', decided_by = $2, decided_at = NOW()
         WHERE category_id = $1 AND status = 'pending'`,
        [categoryId, admin.id],
      );
      const category = await summaryOf(client, categoryId);
      await client.query(
        `UPDATE goals SET status = 'active', goal_type = $2, updated_at = NOW()
         WHERE category_id = $1 AND status = 'pending'`,
        [categoryId, category.goal_type],
      );
      return { status: 'ok', category, name: category.name, proposer_id: type.proposed_by };
    });
  } catch (err) {
    const taken = nameTaken(err);
    if (taken) return taken;
    throw err;
  }
}

export type RejectTypeResult =
  | { status: 'ok'; name: string; proposer_id: string | null; note: string | null }
  | { status: 'not_found' }
  | { status: 'not_pending' };

/** Rejects a pending type and its units; the goals waiting on it become 'rejected'. */
export async function rejectGoalType(
  admin: MemberContext,
  categoryId: string,
  note?: string,
): Promise<RejectTypeResult> {
  if (!isUuid(categoryId)) return { status: 'not_found' };
  const decisionNote = note?.trim() ? note.trim() : null;
  return inTransaction(async (client): Promise<RejectTypeResult> => {
    const type = await lockType(client, admin, categoryId);
    if (!type) return { status: 'not_found' };
    if (type.status !== 'pending') return { status: 'not_pending' };

    await client.query(
      `UPDATE categories SET status = 'rejected', decided_by = $2, decided_at = NOW(), decision_note = $3
       WHERE id = $1`,
      [categoryId, admin.id, decisionNote],
    );
    await client.query(
      `UPDATE category_units SET status = 'rejected', decided_by = $2, decided_at = NOW(), decision_note = $3
       WHERE category_id = $1 AND status = 'pending'`,
      [categoryId, admin.id, decisionNote],
    );
    await client.query(
      `UPDATE goals SET status = 'rejected', updated_at = NOW()
       WHERE category_id = $1 AND status = 'pending'`,
      [categoryId],
    );
    return { status: 'ok', name: type.name, proposer_id: type.proposed_by, note: decisionNote };
  });
}

export type UpdateTypeResult =
  | { status: 'ok'; category: GoalTypeSummary }
  | { status: 'not_found' }
  | { status: 'invalid_unit'; message: string }
  | { status: 'name_taken'; what: 'type' | 'unit' };

/**
 * An admin's edit of an approved type: name, icon, rates and extra units. Renaming or removing a
 * unit is not possible (goals store the unit's name), and nothing here touches goals: a changed
 * rate only affects future conversions and displays.
 */
export async function updateGoalType(
  admin: MemberContext,
  categoryId: string,
  edits: Omit<TypeEdits, 'goal_type'>,
): Promise<UpdateTypeResult> {
  if (!isUuid(categoryId)) return { status: 'not_found' };
  try {
    return await inTransaction(async (client): Promise<UpdateTypeResult> => {
      const type = await lockType(client, admin, categoryId);
      if (!type || type.status !== 'approved') return { status: 'not_found' };

      const edited = await applyEdits(client, categoryId, edits, admin, false);
      if (edited.status !== 'ok') return edited;
      return { status: 'ok', category: await summaryOf(client, categoryId) };
    });
  } catch (err) {
    const taken = nameTaken(err);
    if (taken) return taken;
    throw err;
  }
}

// ── Deciding on a unit ─────────────────────────────────────────────────────

interface LockedUnit {
  id: string;
  name: string;
  status: ApprovalStatus;
  category_id: string;
  category_name: string;
  category_status: ApprovalStatus;
  proposed_by: string | null;
}

async function lockUnit(
  client: Queryable,
  admin: MemberContext,
  unitId: string,
): Promise<LockedUnit | null> {
  const { rows } = await client.query<LockedUnit>(
    `SELECT cu.id, cu.name, cu.status, cu.category_id, cu.proposed_by,
            c.name AS category_name, c.status AS category_status
     FROM category_units cu
     JOIN categories c ON c.id = cu.category_id
     WHERE cu.id = $1 AND c.group_id = $2 FOR UPDATE OF cu`,
    [unitId, admin.group_id],
  );
  return rows[0] ?? null;
}

export type ApproveUnitResult =
  | { status: 'ok'; unit: CategoryUnit; category_name: string; proposer_id: string | null }
  | { status: 'not_found' }
  | { status: 'not_pending' };

/** Approves a pending unit (optionally fixing its rate) and activates the goals waiting on it. */
export async function approveUnit(
  admin: MemberContext,
  unitId: string,
  edits: { to_base?: number },
): Promise<ApproveUnitResult> {
  if (!isUuid(unitId)) return { status: 'not_found' };
  return inTransaction(async (client): Promise<ApproveUnitResult> => {
    const unit = await lockUnit(client, admin, unitId);
    if (!unit) return { status: 'not_found' };
    // A unit of a type under review is decided together with the type
    if (unit.status !== 'pending' || unit.category_status !== 'approved')
      return { status: 'not_pending' };

    const { rows } = await client.query(
      `UPDATE category_units SET status = 'approved',
           to_base = CASE WHEN is_main THEN to_base ELSE COALESCE($2, to_base) END,
           decided_by = $3, decided_at = NOW()
       WHERE id = $1
       RETURNING id, name, to_base, is_main, sort_order`,
      [unitId, edits.to_base ?? null, admin.id],
    );
    await client.query(
      `UPDATE goals SET status = 'active', updated_at = NOW()
       WHERE category_id = $1 AND status = 'pending' AND lower(unit) = lower($2)`,
      [unit.category_id, unit.name],
    );
    return {
      status: 'ok',
      unit: parseUnits(rows)[0],
      category_name: unit.category_name,
      proposer_id: unit.proposed_by,
    };
  });
}

export type RejectUnitResult =
  | {
      status: 'ok';
      unit_name: string;
      category_name: string;
      proposer_id: string | null;
      note: string | null;
    }
  | { status: 'not_found' }
  | { status: 'not_pending' };

/** Rejects a pending unit; the goals waiting on it become 'rejected'. */
export async function rejectUnit(
  admin: MemberContext,
  unitId: string,
  note?: string,
): Promise<RejectUnitResult> {
  if (!isUuid(unitId)) return { status: 'not_found' };
  const decisionNote = note?.trim() ? note.trim() : null;
  return inTransaction(async (client): Promise<RejectUnitResult> => {
    const unit = await lockUnit(client, admin, unitId);
    if (!unit) return { status: 'not_found' };
    if (unit.status !== 'pending' || unit.category_status !== 'approved')
      return { status: 'not_pending' };

    // Not the main unit any more: a rejected unit must not hold the type's one main-unit slot
    await client.query(
      `UPDATE category_units SET status = 'rejected', is_main = FALSE, decided_by = $2, decided_at = NOW(), decision_note = $3
       WHERE id = $1`,
      [unitId, admin.id, decisionNote],
    );
    await client.query(
      `UPDATE goals SET status = 'rejected', updated_at = NOW()
       WHERE category_id = $1 AND status = 'pending' AND lower(unit) = lower($2)`,
      [unit.category_id, unit.name],
    );
    return {
      status: 'ok',
      unit_name: unit.name,
      category_name: unit.category_name,
      proposer_id: unit.proposed_by,
      note: decisionNote,
    };
  });
}

// ── Using a type for a goal ────────────────────────────────────────────────

/**
 * Can an entry for a goal in `goalUnit` be logged in `loggedUnit`? Yes for the goal's own unit
 * (any case), and for another approved unit of the same type when both units have a rate.
 */
export async function canLogInUnit(
  categoryId: string | null,
  goalUnit: string,
  loggedUnit: string,
  db: Pick<PoolClient, 'query'> = pool,
): Promise<boolean> {
  const goalKey = goalUnit.toLowerCase();
  const loggedKey = loggedUnit.toLowerCase();
  if (goalKey === loggedKey) return true;
  if (!categoryId) return false;

  const { rows } = await db.query<{ name: string; to_base: string | null }>(
    `SELECT name, to_base FROM category_units
     WHERE category_id = $1 AND status = 'approved' AND lower(name) = ANY($2)`,
    [categoryId, [goalKey, loggedKey]],
  );
  const convertible = (key: string) =>
    rows.some((r) => r.name.toLowerCase() === key && r.to_base !== null);
  return convertible(goalKey) && convertible(loggedKey);
}

export type ResolveGoalTypeResult =
  | {
      status: 'ok';
      category: { id: string; name: string; goal_type: GoalType };
      /** The unit's canonical spelling, whatever case the caller typed. */
      unit: string;
      goalStatus: GoalStatus;
    }
  | { status: 'unknown_category' | 'unknown_unit' };

/**
 * Checks that `categoryId` is a type of my group and `unit` one of its units, and works out the
 * status a goal on them gets. With `allowOwnPending` I may also use a type or unit I proposed
 * myself that is still waiting (the goal then waits too); otherwise only approved ones count.
 */
export async function resolveGoalType(
  member: MemberContext,
  categoryId: string,
  unit: string,
  options: { allowOwnPending: boolean },
): Promise<ResolveGoalTypeResult> {
  if (!isUuid(categoryId)) return { status: 'unknown_category' };

  const { rows: types } = await pool.query<{
    id: string;
    name: string;
    goal_type: GoalType;
    status: ApprovalStatus;
    proposed_by: string | null;
  }>(
    'SELECT id, name, goal_type, status, proposed_by FROM categories WHERE id = $1 AND group_id = $2',
    [categoryId, member.group_id],
  );
  const type = types[0];
  if (!type || type.status === 'rejected') return { status: 'unknown_category' };

  const isMine = (proposedBy: string | null) => options.allowOwnPending && proposedBy === member.id;
  if (type.status === 'pending' && !isMine(type.proposed_by)) return { status: 'unknown_category' };

  const { rows: units } = await pool.query<{
    id: string;
    name: string;
    status: ApprovalStatus;
    proposed_by: string | null;
  }>(
    `SELECT id, name, status, proposed_by FROM category_units
     WHERE category_id = $1 AND lower(name) = lower($2) AND status <> 'rejected'
     ORDER BY created_at LIMIT 1`,
    [categoryId, unit],
  );
  const found = units[0];
  if (!found) return { status: 'unknown_unit' };
  if (found.status === 'pending' && !isMine(found.proposed_by)) return { status: 'unknown_unit' };

  const waiting = type.status === 'pending' || found.status === 'pending';
  return {
    status: 'ok',
    category: { id: type.id, name: type.name, goal_type: type.goal_type },
    unit: found.name,
    goalStatus: waiting ? 'pending' : 'active',
  };
}
