import { Router, Request, Response, NextFunction } from 'express';
import { getCurrentMember } from '../auth/currentMember';
import { authUserOf } from '../middleware/requireAuth';
import { claimRedeemLimiter } from '../middleware/rateLimit';
import { redeemClaimToken } from '../services/claimService';

const router = Router();

// A session is needed, but not a profile (the profile is what the token attaches). Sets
// req.authUser, which also lets the rate limiter count attempts per person.
async function requireClaimSession(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { authUser } = await getCurrentMember(req);
    if (!authUser) {
      res.status(401).json({ error: 'Sign in to claim this profile' });
      return;
    }
    req.authUser = authUser;
    next();
  } catch (err) {
    next(err);
  }
}

// POST /api/claims/:token — attach the signed-in login to the profile the token was issued for
router.post(
  '/:token',
  requireClaimSession,
  claimRedeemLimiter,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await redeemClaimToken(req.params.token, authUserOf(req).id);
      switch (result.status) {
        case 'ok':
          res.json({ member: result.member });
          return;
        case 'not_found':
          res.status(404).json({ error: 'This claim link is not valid' });
          return;
        case 'expired':
          res.status(410).json({ error: 'This claim link has expired or was already used' });
          return;
        case 'conflict':
          res.status(409).json({ error: 'This login is already linked to a different profile' });
          return;
      }
    } catch (err) {
      next(err);
    }
  },
);

export default router;
