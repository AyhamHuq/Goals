import { Router, Request, Response, NextFunction } from 'express';
import { getCurrentMember } from '../auth/currentMember';
import { redeemClaimToken } from '../services/claimService';

const router = Router();

// POST /api/claims/:token — attach the signed-in login to the profile the token was issued for
router.post('/:token', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { authUser } = await getCurrentMember(req);
    if (!authUser) {
      res.status(401).json({ error: 'Sign in to claim this profile' });
      return;
    }

    const result = await redeemClaimToken(req.params.token, authUser.id);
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
});

export default router;
