import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool';
import { validate } from '../middleware/validate';
import { memberOf } from '../middleware/requireAuth';
import { categoryUnitsJson, parseUnits } from '../services/categoryUnits';

const router = Router();

// group_id is accepted (old clients still send it) but ignored: categories are always my group's.
const createCategorySchema = z.object({
  group_id: z.string().optional(),
  name: z.string().min(1).max(100),
  icon: z.string().max(50).optional(),
});

// GET /api/categories — my group's goal types: each category with its units (main first) and how
// many non-archived goals the group has in it for the current month
router.get('/', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const periodKey = new Date().toISOString().slice(0, 7);
    const result = await pool.query(
      `SELECT c.id, c.name, c.icon, c.sort_order, c.goal_type,
              ${categoryUnitsJson('c.id')} AS units,
              (SELECT COUNT(*)::int FROM goals g
               WHERE g.category_id = c.id AND g.period_key = $2 AND NOT g.is_archived) AS goals_this_month
       FROM categories c
       WHERE c.group_id = $1
       ORDER BY c.sort_order ASC, c.created_at ASC`,
      [memberOf(req).group_id, periodKey],
    );
    res.json(
      result.rows.map((row) => ({
        ...row,
        units: parseUnits(row.units),
        goals_this_month: Number(row.goals_this_month),
      })),
    );
  } catch (err) {
    next(err);
  }
});

// POST /api/categories — create a category in my group
router.post(
  '/',
  validate(createCategorySchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { name, icon } = req.body as z.infer<typeof createCategorySchema>;
      const result = await pool.query(
        `INSERT INTO categories (group_id, name, icon)
         VALUES ($1, $2, $3)
         RETURNING *`,
        [memberOf(req).group_id, name, icon ?? null],
      );
      res.status(201).json(result.rows[0]);
    } catch (err) {
      next(err);
    }
  },
);

export default router;
