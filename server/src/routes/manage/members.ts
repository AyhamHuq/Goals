import { Router, Request, Response, NextFunction } from 'express';
import { memberOf } from '../../middleware/requireAuth';
import {
  appOrigin,
  createMemberClaimLink,
  listMembers,
  nudgeMember,
  INACTIVE_AFTER_DAYS,
} from '../../services/manageService';

const router = Router();

// GET /api/manage/members
router.get('/members', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const members = await listMembers(memberOf(req).group_id);
    res.json({ members, inactive_after_days: INACTIVE_AFTER_DAYS });
  } catch (err) {
    next(err);
  }
});

// POST /api/manage/members/:id/claim-link — a one-time link that attaches a login to an unclaimed profile
router.post(
  '/members/:id/claim-link',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await createMemberClaimLink(memberOf(req).group_id, req.params.id);
      if (result.status !== 'ok') {
        if (result.status === 'not_found') res.status(404).json({ error: 'Member not found' });
        else res.status(409).json({ error: 'already_claimed' });
        return;
      }
      res.status(201).json({ url: `${appOrigin()}/claim/${result.token}`, expires_at: result.expires_at });
    } catch (err) {
      next(err);
    }
  },
);

// POST /api/manage/members/:id/nudge
router.post(
  '/members/:id/nudge',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const me = memberOf(req);
      const result = await nudgeMember(me.group_id, me.id, req.params.id);
      switch (result.status) {
        case 'not_found':
          res.status(404).json({ error: 'Member not found' });
          return;
        case 'self':
          res.status(400).json({ error: 'You cannot nudge yourself' });
          return;
        case 'already_nudged':
        case 'no_devices':
        case 'not_now':
          res.status(409).json({ error: result.status });
          return;
        default:
          res.json({ devices: result.devices });
      }
    } catch (err) {
      next(err);
    }
  },
);

export default router;
