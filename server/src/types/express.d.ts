import type { MemberContext } from './index';
import type { AuthUser } from '../auth/currentMember';

declare global {
  namespace Express {
    interface Request {
      /** Set by requireMember / requireGroupAdmin / requireSession (when a profile exists). Read it with memberOf(req). */
      member?: MemberContext;
      /** Set by requireSession: the login behind the session, with or without a profile. Read it with authUserOf(req). */
      authUser?: AuthUser;
    }
  }
}

export {};
