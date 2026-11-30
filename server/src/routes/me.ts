import { Router, Request, Response, NextFunction } from 'express';
import { config } from '../config';
import { getCurrentMember } from '../auth/currentMember';

const router = Router();

// GET /api/me — who is signed in. 200 with nulls when signed out, so clients can probe it.
router.get('/me', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { authUser, member } = await getCurrentMember(req);
    res.json({
      authUser: authUser ? { id: authUser.id, email: authUser.email, name: authUser.name } : null,
      member,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/auth-config — which sign-in methods the client should offer.
// (Not under /api/auth/*, which Better Auth owns.)
router.get('/auth-config', (_req: Request, res: Response) => {
  res.json({ google: Boolean(config.googleClientId && config.googleClientSecret) });
});

export default router;
