import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate';
import { memberOf, requireGroupAdmin } from '../middleware/requireAuth';
import { deliver } from '../services/notifications/dispatcher';
import { composedEvent } from '../services/notifications/events';
import type { Message } from '../services/notifications/types';
import { logger } from '../logger';
import {
  approveGoalType,
  approveUnit,
  listGoalTypes,
  listRequests,
  proposeGoalType,
  proposeUnit,
  rejectGoalType,
  rejectUnit,
  updateGoalType,
} from '../services/goalTypeService';
import { appToday } from '../services/appClock';

const router = Router();
const log = logger.child({ module: 'categories' });

// ── Validation ─────────────────────────────────────────────────────────────

const typeName = z.string().trim().min(1).max(100);
const typeIcon = z.string().trim().min(1).max(50);
const unitName = z.string().trim().min(1).max(50);
const goalType = z.enum(['accumulation', 'measurement']);
/** How many main units one of this unit is. Approximate rates are fine, e.g. 1 lecture = 3 hours. */
const rate = z.number().positive().max(1_000_000_000);

const hasUniqueNames = (units: { name: string }[]) =>
  new Set(units.map((u) => u.name.toLowerCase())).size === units.length;

const proposeTypeSchema = z
  .object({
    group_id: z.string().optional(), // ignored: types are always created in my group
    name: typeName,
    icon: typeIcon,
    goal_type: goalType,
    // units[0] is the main unit: its rate is ignored (stored as 1); every other unit needs one
    units: z
      .array(z.object({ name: unitName, to_base: rate.optional() }))
      .min(1)
      .max(10),
  })
  .refine((data) => data.units.slice(1).every((u) => u.to_base !== undefined), {
    message: 'Every unit but the first needs a rate (to_base)',
    path: ['units'],
  })
  .refine((data) => hasUniqueNames(data.units), {
    message: 'Unit names must be unique',
    path: ['units'],
  });

const proposeUnitSchema = z.object({ name: unitName, to_base: rate.optional() });

const editFields = {
  name: typeName.optional(),
  icon: typeIcon.optional(),
  units: z
    .array(z.object({ id: z.string(), to_base: rate }))
    .max(50)
    .optional(),
  add_units: z
    .array(z.object({ name: unitName, to_base: rate }))
    .max(10)
    .refine(hasUniqueNames, { message: 'Unit names must be unique' })
    .optional(),
};

/** A body that may be left out altogether (the approve and reject buttons send none). */
const optionalBody = <T extends z.ZodType>(schema: T) => z.preprocess((body) => body ?? {}, schema);

const approveTypeSchema = optionalBody(z.object({ ...editFields, goal_type: goalType.optional() }));
const patchTypeSchema = z.object(editFields); // goal_type is not editable here, so it is dropped
const approveUnitSchema = optionalBody(z.object({ to_base: rate.optional() }));
const rejectSchema = optionalBody(z.object({ note: z.string().trim().max(300).optional() }));

// ── Helpers ────────────────────────────────────────────────────────────────

/** Fire and forget: a failed push must never fail (or slow down) the request. */
function notify(userId: string | null, message: Message): void {
  if (!userId) return;
  deliver(userId, message).catch((err) =>
    log.error({ err, userId }, 'goal type notification failed'),
  );
}

// ── Members ────────────────────────────────────────────────────────────────

// GET /api/categories — my group's approved goal types: each with its approved units (main first)
// and how many non-archived active goals the group has in it this month
router.get('/', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const periodKey = appToday().slice(0, 7);
    res.json(await listGoalTypes(memberOf(req).group_id, periodKey));
  } catch (err) {
    next(err);
  }
});

// POST /api/categories — propose a goal type (a category with its units). Approved at once for an
// admin; pending for a member, whose group admins get a push notification.
router.post(
  '/',
  validate(proposeTypeSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { name, icon, goal_type, units } = req.body as z.infer<typeof proposeTypeSchema>;
      const result = await proposeGoalType(memberOf(req), { name, icon, goal_type, units });
      if (result.status === 'duplicate') {
        res.status(409).json({ error: 'A goal type with that name already exists' });
        return;
      }
      for (const adminId of result.admin_ids) {
        notify(
          adminId,
          composedEvent('goal_type_proposal', `goal_type_proposal:${result.category.id}`, {
            what: 'type',
            proposerName: result.proposer_name,
            typeName: result.category.name,
          }),
        );
      }
      res.status(201).json({ category: result.category, status: result.category.status });
    } catch (err) {
      next(err);
    }
  },
);

// ── Admin: the inbox (registered before the /:id routes) ───────────────────

// GET /api/categories/requests — pending types and units of my group
router.get(
  '/requests',
  requireGroupAdmin,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      res.json(await listRequests(memberOf(req).group_id));
    } catch (err) {
      next(err);
    }
  },
);

// POST /api/categories/units/:unitId/approve — { to_base? }
router.post(
  '/units/:unitId/approve',
  requireGroupAdmin,
  validate(approveUnitSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await approveUnit(memberOf(req), req.params.unitId, req.body);
      if (result.status !== 'ok') {
        res.status(result.status === 'not_found' ? 404 : 409).json({
          error:
            result.status === 'not_found'
              ? 'Unit not found'
              : 'This unit is not waiting for approval',
        });
        return;
      }
      notify(
        result.proposer_id,
        composedEvent('goal_type_decision', `goal_type_decision:${req.params.unitId}:approved`, {
          what: 'unit',
          approved: true,
          typeName: result.category_name,
          unitName: result.unit.name,
        }),
      );
      res.json({ unit: result.unit });
    } catch (err) {
      next(err);
    }
  },
);

// POST /api/categories/units/:unitId/reject — { note? }
router.post(
  '/units/:unitId/reject',
  requireGroupAdmin,
  validate(rejectSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await rejectUnit(memberOf(req), req.params.unitId, req.body.note);
      if (result.status !== 'ok') {
        res.status(result.status === 'not_found' ? 404 : 409).json({
          error:
            result.status === 'not_found'
              ? 'Unit not found'
              : 'This unit is not waiting for approval',
        });
        return;
      }
      notify(
        result.proposer_id,
        composedEvent('goal_type_decision', `goal_type_decision:${req.params.unitId}:rejected`, {
          what: 'unit',
          approved: false,
          typeName: result.category_name,
          unitName: result.unit_name,
          note: result.note,
        }),
      );
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  },
);

// ── Members: proposing a unit ──────────────────────────────────────────────

// POST /api/categories/:id/units — propose a unit on an approved type of my group
router.post(
  '/:id/units',
  validate(proposeUnitSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await proposeUnit(memberOf(req), req.params.id, req.body);
      if (result.status === 'not_found') {
        res.status(404).json({ error: 'Goal type not found' });
        return;
      }
      if (result.status === 'duplicate') {
        res.status(409).json({ error: 'That unit already exists on this goal type' });
        return;
      }
      if (result.status === 'rate_required') {
        res.status(400).json({ error: 'to_base is required: how many main units one of these is' });
        return;
      }
      for (const adminId of result.admin_ids) {
        notify(
          adminId,
          composedEvent('goal_type_proposal', `goal_type_proposal:${result.unit.id}`, {
            what: 'unit',
            proposerName: result.proposer_name,
            typeName: result.category_name,
            unitName: result.unit.name,
          }),
        );
      }
      res.status(201).json({ unit: result.unit, status: result.unit_status });
    } catch (err) {
      next(err);
    }
  },
);

// ── Admin: deciding on, and editing, a type ────────────────────────────────

// POST /api/categories/:id/approve — optional edits: { name?, icon?, goal_type?, units?, add_units? }
router.post(
  '/:id/approve',
  requireGroupAdmin,
  validate(approveTypeSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await approveGoalType(memberOf(req), req.params.id, req.body);
      switch (result.status) {
        case 'not_found':
          res.status(404).json({ error: 'Goal type not found' });
          return;
        case 'not_pending':
          res.status(409).json({ error: 'This goal type is not waiting for approval' });
          return;
        case 'invalid_unit':
          res.status(400).json({ error: result.message });
          return;
        case 'name_taken':
          res.status(409).json({ error: `That ${result.what} name is already taken` });
          return;
      }
      notify(
        result.proposer_id,
        composedEvent('goal_type_decision', `goal_type_decision:${req.params.id}:approved`, {
          what: 'type',
          approved: true,
          typeName: result.name,
        }),
      );
      res.json({ category: result.category });
    } catch (err) {
      next(err);
    }
  },
);

// POST /api/categories/:id/reject — { note? }
router.post(
  '/:id/reject',
  requireGroupAdmin,
  validate(rejectSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await rejectGoalType(memberOf(req), req.params.id, req.body.note);
      if (result.status === 'not_found') {
        res.status(404).json({ error: 'Goal type not found' });
        return;
      }
      if (result.status === 'not_pending') {
        res.status(409).json({ error: 'This goal type is not waiting for approval' });
        return;
      }
      notify(
        result.proposer_id,
        composedEvent('goal_type_decision', `goal_type_decision:${req.params.id}:rejected`, {
          what: 'type',
          approved: false,
          typeName: result.name,
          note: result.note,
        }),
      );
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  },
);

// PATCH /api/categories/:id — an admin edits an approved type: { name?, icon?, units?, add_units? }
router.patch(
  '/:id',
  requireGroupAdmin,
  validate(patchTypeSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const edits = req.body as z.infer<typeof patchTypeSchema>;
      if (Object.keys(edits).length === 0) {
        res.status(400).json({ error: 'No fields to update' });
        return;
      }
      const result = await updateGoalType(memberOf(req), req.params.id, edits);
      switch (result.status) {
        case 'not_found':
          res.status(404).json({ error: 'Goal type not found' });
          return;
        case 'invalid_unit':
          res.status(400).json({ error: result.message });
          return;
        case 'name_taken':
          res.status(409).json({ error: `That ${result.what} name is already taken` });
          return;
      }
      res.json({ category: result.category });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
