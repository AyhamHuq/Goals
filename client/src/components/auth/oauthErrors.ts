// Google sign-in failures come back as `?error=<code>` on the page that started them
// (AuthScreen passes its own path as Better Auth's errorCallbackURL).

const MESSAGES: Record<string, string> = {
  // The email already has a password login. Better Auth won't attach Google to it until the
  // email is verified, which keeps someone from pre-registering another person's address.
  account_not_linked:
    'This email already has an account with a password. Sign in with your email and password instead.',
  access_denied: 'Google sign-in was cancelled.',
};

const FALLBACK = "Google sign-in didn't work. Try again, or use your email and password.";

export function oauthErrorMessage(code: string): string {
  return MESSAGES[code] ?? FALLBACK;
}

/** Reads and removes `?error=` (and `error_description`) from the address bar. */
export function takeOAuthError(): string | null {
  const url = new URL(window.location.href);
  const code = url.searchParams.get('error');
  if (!code) return null;
  url.searchParams.delete('error');
  url.searchParams.delete('error_description');
  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  return oauthErrorMessage(code);
}
