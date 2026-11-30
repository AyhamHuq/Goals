import type { MemberContext } from './index';

declare global {
  namespace Express {
    interface Request {
      /** Set by requireMember / requireGroupAdmin. Read it with memberOf(req). */
      member?: MemberContext;
    }
  }
}

export {};
