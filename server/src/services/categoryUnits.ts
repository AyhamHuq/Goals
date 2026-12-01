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
 * SQL expression: the units of the category whose id is `categoryIdExpr`, as a JSON array (main
 * unit first, never NULL), for use in a SELECT list.
 */
export function categoryUnitsJson(categoryIdExpr: string): string {
  return `COALESCE((
    SELECT json_agg(
             json_build_object(
               'id', cu.id, 'name', cu.name, 'to_base', cu.to_base,
               'is_main', cu.is_main, 'sort_order', cu.sort_order
             )
             ORDER BY cu.sort_order, cu.created_at
           )
    FROM category_units cu
    WHERE cu.category_id = ${categoryIdExpr}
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
