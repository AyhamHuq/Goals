import { Router, Request, Response, NextFunction } from 'express';
import { config } from '../config';
import { pool } from '../db/pool';
import { DEMO_EMAIL_DOMAIN } from '../services/demoLoginService';
import { getCurrentMember } from '../auth/currentMember';
import { getPendingRequest } from '../services/groupService';

const router = Router();

// GET /api/me — who is signed in. 200 with nulls when signed out, so clients can probe it.
router.get('/me', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { authUser, member } = await getCurrentMember(req);
    // The join request a login without a profile is waiting on
    const pendingRequest = authUser && !member ? await getPendingRequest(authUser.id) : null;
    res.json({
      authUser: authUser ? { id: authUser.id, email: authUser.email, name: authUser.name } : null,
      member,
      pendingRequest,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/auth-config — which sign-in methods the client should offer.
// (Not under /api/auth/*, which Better Auth owns.)
// With quickLogin on (demo, sandbox, local dev) it also lists the demo accounts for the
// "Try as..." row, plus the shared demo password: those environments hold throwaway data only.
router.get('/auth-config', async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const google = Boolean(config.googleClientId && config.googleClientSecret);
    // "Forgot password?" only works when the server can actually send email.
    const passwordReset = config.emailEnabled;
    if (!config.quickLogin) {
      res.json({ google, quickLogin: false, passwordReset });
      return;
    }
    const { rows } = await pool.query<{ display_name: string; email: string; avatar_color: string }>(
      `SELECT u.display_name, a.email, u.avatar_color
       FROM users u JOIN auth_user a ON a.id = u.auth_user_id
       WHERE a.email LIKE $1
       ORDER BY u.sort_order ASC, u.display_name ASC`,
      [`%@${DEMO_EMAIL_DOMAIN}`],
    );
    res.json({
      google,
      quickLogin: true,
      passwordReset,
      demoAccounts: rows,
      demoPassword: config.demoPassword,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
