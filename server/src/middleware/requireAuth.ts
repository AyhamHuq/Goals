import { Request, Response, NextFunction } from 'express';
import { getCurrentMember, type AuthUser } from '../auth/currentMember';
import type { MemberContext } from '../types';

/**
 * Resolves the signed-in member, or answers the request itself and returns null:
 * 401 without a session, 403 { error: 'no_profile' } when the login has no `users` profile yet.
 */
async function resolveMember(req: Request, res: Response): Promise<MemberContext | null> {
  if (req.member) return req.member; // already resolved earlier in this request

  const { authUser, member } = await getCurrentMember(req);
  if (!authUser) {
    res.status(401).json({ error: 'Unauthorized' });
    return null;
  }
  if (!member) {
    res.status(403).json({ error: 'no_profile' });
    return null;
  }
  req.member = { id: member.id, group_id: member.group_id, role: member.role };
  return req.member;
}

/** Requires a session with a profile. Sets `req.member`. */
export async function requireMember(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (await resolveMember(req, res)) next();
  } catch (err) {
    next(err);
  }
}

/** requireMember plus the admin role of the member's own group. Safe to use on its own. */
export async function requireGroupAdmin(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const member = await resolveMember(req, res);
    if (!member) return;
    if (member.role !== 'admin') {
      res.status(403).json({ error: 'Group admin only' });
      return;
    }
    next();
  } catch (err) {
    next(err);
  }
}

/** The member for a request that went through requireMember / requireGroupAdmin. */
export function memberOf(req: Request): MemberContext {
  if (!req.member) throw new Error('memberOf() called on a route without requireMember');
  return req.member;
}

/**
 * Requires a session but not a profile: for the routes a freshly signed-up person uses to
 * create or join a group. Sets `req.authUser`, and `req.member` when the login already has a profile.
 */
export async function requireSession(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const { authUser, member } = await getCurrentMember(req);
    if (!authUser) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    req.authUser = authUser;
    if (member) req.member = { id: member.id, group_id: member.group_id, role: member.role };
    next();
  } catch (err) {
    next(err);
  }
}

/** The login for a request that went through requireSession. */
export function authUserOf(req: Request): AuthUser {
  if (!req.authUser) throw new Error('authUserOf() called on a route without requireSession');
  return req.authUser;
}
