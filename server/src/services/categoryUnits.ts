import type { PoolClient } from 'pg';
import type { SeedCategory } from '../constants/defaultCategories';
import type { CategoryUnit } from '../types';

/** Inserts a category and its units (main unit first) for a group; returns the category id. */
export async function insertCategoryWithUnits(
  client: Pick<PoolClient, 'query'>,
  groupId: string,
  category: SeedCategory,
  sortOrder: number,
): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO categories (group_id, name, icon, sort_order, goal_type)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [groupId, category.name, category.icon, sortOrder, category.goal_type],
  );
  const categoryId = rows[0].id;
  for (let i = 0; i < category.units.length; i++) {
    const unit = category.units[i];
    await client.query(
      `INSERT INTO category_units (category_id, name, to_base, is_main, sort_order)
       VALUES ($1, $2, $3, $4, $5)`,
      [categoryId, unit.name, unit.to_base, unit.is_main, i],
    );
  }
  return categoryId;
}

/**
 * Which units `categoryUnitsJson` returns:
 * - `approved`: the usable units (the default)
 * - `all`: every unit, whatever its state (a type under review, listed for its admin)
 * - `display`: approved units, plus every unit of a type that is itself not approved. A goal on a
 *   pending type shows its own (pending) units; a goal on an approved type only sees approved ones.
 */
export type UnitsScope = 'approved' | 'all' | 'display';

function unitScopeSql(scope: UnitsScope): string {
  switch (scope) {
    case 'all':
      return 'TRUE';
    case 'display':
      return `(cu.status = 'approved'
               OR EXISTS (SELECT 1 FROM categories cx WHERE cx.id = cu.category_id AND cx.status <> 'approved'))`;
    default:
      return `cu.status = 'approved'`;
  }
}

/**
 * SQL expression: the units of the category whose id is `categoryIdExpr`, as a JSON array (main
 * unit first, never NULL), for use in a SELECT list.
 */
export function categoryUnitsJson(categoryIdExpr: string, scope: UnitsScope = 'approved'): string {
  return `COALESCE((
    SELECT json_agg(
             json_build_object(
               'id', cu.id, 'name', cu.name, 'to_base', cu.to_base,
               'is_main', cu.is_main, 'sort_order', cu.sort_order
             )
             ORDER BY cu.sort_order, cu.created_at
           )
    FROM category_units cu
    WHERE cu.category_id = ${categoryIdExpr} AND ${unitScopeSql(scope)}
  ), '[]'::json)`;
}

/** Normalises the units a query returned: `to_base` is a JS number or null (NUMERIC arrives as a string). */
export function parseUnits(raw: unknown): CategoryUnit[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((u) => ({
    id: u.id,
    name: u.name,
    to_base: u.to_base == null ? null : Number(u.to_base),
    is_main: Boolean(u.is_main),
    sort_order: Number(u.sort_order),
  }));
}
