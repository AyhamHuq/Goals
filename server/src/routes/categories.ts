import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool';
import { validate } from '../middleware/validate';
import { memberOf } from '../middleware/requireAuth';

const router = Router();

// group_id is accepted (old clients still send it) but ignored: categories are always my group's.
const createCategorySchema = z.object({
  group_id: z.string().optional(),
  name: z.string().min(1).max(100),
  icon: z.string().max(50).optional(),
});

// GET /api/categories — list categories for my group
router.get('/', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const result = await pool.query(
      'SELECT * FROM categories WHERE group_id = $1 ORDER BY sort_order ASC',
      [memberOf(req).group_id],
    );
    res.json(result.rows);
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
