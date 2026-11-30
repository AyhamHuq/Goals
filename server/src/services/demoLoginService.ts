import { pool } from '../db/pool';
import { config } from '../config';
import { getAuth } from '../auth/auth';

/** Demo logins live on this reserved domain, so they are easy to tell from real accounts. */
export const DEMO_EMAIL_DOMAIN = 'demo.local';

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'user';
}

async function findAuthUserId(email: string): Promise<string | null> {
  const { rows } = await pool.query<{ id: string }>('SELECT id FROM auth_user WHERE email = $1', [email]);
  return rows[0]?.id ?? null;
}

/**
 * Gives every profile without a login a real Better Auth email/password login
 * (`<name>@demo.local`, password DEMO_PASSWORD) and links it via users.auth_user_id, so the
 * "Try as..." row signs in through the same path as everyone else. Only runs when
 * config.quickLogin is on (demo, sandbox, local dev). Idempotent: profiles that already have a
 * login are skipped, and an existing demo login is reused rather than re-created.
 */
export async function ensureDemoLogins(): Promise<number> {
  if (!config.quickLogin) return 0;

  const { rows: profiles } = await pool.query<{ id: string; display_name: string }>(
    'SELECT id, display_name FROM users WHERE auth_user_id IS NULL ORDER BY sort_order ASC',
  );
  if (profiles.length === 0) return 0;

  const auth = await getAuth();
  for (const profile of profiles) {
    const slug = slugify(profile.display_name);
    let email = `${slug}@${DEMO_EMAIL_DOMAIN}`;
    let authUserId = await findAuthUserId(email);

    // Same first name in two groups: the second profile gets a suffixed address
    if (authUserId) {
      const { rows: taken } = await pool.query('SELECT 1 FROM users WHERE auth_user_id = $1', [authUserId]);
      if (taken.length > 0) {
        email = `${slug}-${profile.id.slice(0, 8)}@${DEMO_EMAIL_DOMAIN}`;
        authUserId = await findAuthUserId(email);
      }
    }

    if (!authUserId) {
      const created = await auth.api.signUpEmail({
        body: { name: profile.display_name, email, password: config.demoPassword },
      });
      authUserId = created.user.id;
    }

    await pool.query('UPDATE users SET auth_user_id = $1 WHERE id = $2 AND auth_user_id IS NULL', [
      authUserId,
      profile.id,
    ]);
  }
  return profiles.length;
}
