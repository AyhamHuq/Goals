import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate';
import {
  authUserOf,
  memberOf,
  requireGroupAdmin,
  requireMember,
  requireSession,
} from '../middleware/requireAuth';
import { inviteCodeLimiter } from '../middleware/rateLimit';
import { deliver } from '../services/notifications/dispatcher';
import { composedEvent } from '../services/notifications/events';
import { logger } from '../logger';
import {
  approveJoinRequest,
  cancelJoinRequest,
  createGroup,
  createJoinRequest,
  getGroupDetail,
  listJoinRequests,
  lookupGroup,
  regenerateInviteCode,
  rejectJoinRequest,
  setMemberRole,
} from '../services/groupService';

const router = Router();
const log = logger.child({ module: 'groups' });

const name = z.string().trim().min(1).max(100);

const createGroupSchema = z.object({ name, display_name: name });
const joinSchema = z.object({ code: z.string().trim().min(1).max(32), display_name: name });
const approveSchema = z.object({ link_user_id: z.string().optional() });
const roleSchema = z.object({ role: z.enum(['admin', 'member']) });

// POST /api/groups — create a group and become its admin (signed in, no profile yet)
router.post(
  '/',
  requireSession,
  validate(createGroupSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (req.member) {
        res.status(409).json({ error: 'You are already in a group' });
        return;
      }
      const result = await createGroup(authUserOf(req).id, req.body.name, req.body.display_name);
      if (result.status === 'already_member') {
        res.status(409).json({ error: 'You are already in a group' });
        return;
      }
      res.status(201).json({ group: result.group, member: result.member });
    } catch (err) {
      next(err);
    }
  },
);

// GET /api/groups/lookup/:code — what the join screen shows before the person commits
router.get(
  '/lookup/:code',
  requireSession,
  inviteCodeLimiter,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const group = await lookupGroup(req.params.code);
      if (!group) {
        res.status(404).json({ error: 'No group has this invite code' });
        return;
      }
      res.json(group);
    } catch (err) {
      next(err);
    }
  },
);

// POST /api/groups/join — ask to join a group; its admins get a push notification
router.post(
  '/join',
  requireSession,
  inviteCodeLimiter,
  validate(joinSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (req.member) {
        res.status(409).json({ error: 'You are already in a group' });
        return;
      }
      const { code, display_name } = req.body;
      const result = await createJoinRequest(authUserOf(req).id, code, display_name);
      if (result.status === 'not_found') {
        res.status(404).json({ error: 'No group has this invite code' });
        return;
      }
      if (result.status === 'already_pending') {
        res.status(409).json({ error: 'You already have a request waiting for approval' });
        return;
      }

      // Fire and forget: a failed push must never fail (or slow down) the request
      for (const adminId of result.admin_ids) {
        deliver(
          adminId,
          composedEvent('join_request', `join_request:${result.request.id}`, {
            requesterName: display_name,
            groupName: result.group_name,
          }),
        ).catch((err) => log.error({ err, userId: adminId }, 'join request notification failed'));
      }
      res.status(201).json({ request: result.request, group_name: result.group_name });
    } catch (err) {
      next(err);
    }
  },
);

// DELETE /api/groups/join — withdraw my pending request
router.delete(
  '/join',
  requireSession,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!(await cancelJoinRequest(authUserOf(req).id))) {
        res.status(404).json({ error: 'You have no pending request' });
        return;
      }
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  },
);

// GET /api/groups/current — my group and its members (the invite code only for admins)
router.get(
  '/current',
  requireMember,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const group = await getGroupDetail(memberOf(req));
      if (!group) {
        res.status(404).json({ error: 'Group not found' });
        return;
      }
      res.json(group);
    } catch (err) {
      next(err);
    }
  },
);

// GET /api/groups/requests — pending join requests, plus the profiles a request could be linked to
router.get(
  '/requests',
  requireGroupAdmin,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      res.json(await listJoinRequests(memberOf(req).group_id));
    } catch (err) {
      next(err);
    }
  },
);

// POST /api/groups/requests/:id/approve { link_user_id? } — new profile, or attach to an unclaimed one
router.post(
  '/requests/:id/approve',
  requireGroupAdmin,
  validate(approveSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await approveJoinRequest(memberOf(req), req.params.id, req.body.link_user_id);
      switch (result.status) {
        case 'ok':
          res.json({ member: result.member });
          return;
        case 'not_found':
          res.status(404).json({ error: 'Request not found' });
          return;
        case 'not_pending':
          res.status(409).json({ error: 'This request was already decided or withdrawn' });
          return;
        case 'already_member':
          res.status(409).json({ error: 'This person is already in a group' });
          return;
        case 'invalid_link':
          res.status(400).json({ error: 'Pick an unclaimed profile from your group to link to' });
          return;
      }
    } catch (err) {
      next(err);
    }
  },
);

// POST /api/groups/requests/:id/reject
router.post(
  '/requests/:id/reject',
  requireGroupAdmin,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await rejectJoinRequest(memberOf(req), req.params.id);
      if (result === 'not_found') {
        res.status(404).json({ error: 'Request not found' });
        return;
      }
      if (result === 'not_pending') {
        res.status(409).json({ error: 'This request was already decided or withdrawn' });
        return;
      }
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  },
);

// POST /api/groups/invite-code/regenerate — the old code and link stop working
router.post(
  '/invite-code/regenerate',
  requireGroupAdmin,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      res.json({ invite_code: await regenerateInviteCode(memberOf(req).group_id) });
    } catch (err) {
      next(err);
    }
  },
);

// PATCH /api/groups/members/:id/role { role } — promote or demote someone in my group
router.patch(
  '/members/:id/role',
  requireGroupAdmin,
  validate(roleSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await setMemberRole(memberOf(req), req.params.id, req.body.role);
      if (result.status === 'not_found') {
        res.status(404).json({ error: 'Member not found' });
        return;
      }
      if (result.status === 'last_admin') {
        res.status(409).json({ error: 'A group needs at least one admin' });
        return;
      }
      res.json({ member: result.member });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
