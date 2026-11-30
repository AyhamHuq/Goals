/*
 * An invite code from a /join/:code link, kept for the sign-in detour (Google sends the
 * browser away and back), so onboarding can open on the join step with the code filled in.
 * sessionStorage can throw (private windows, blocked storage); the link still works without it.
 */
const KEY = 'pendingInviteCode';

export function rememberInviteCode(code: string): void {
  try {
    sessionStorage.setItem(KEY, code);
  } catch {
    /* ignore */
  }
}

export function recallInviteCode(): string | null {
  try {
    return sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function forgetInviteCode(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
