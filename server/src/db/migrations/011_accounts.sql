-- Link app profiles (users) to Better Auth identities (auth_user), and add per-profile roles.
-- A profile with auth_user_id NULL is not yet claimed; the avatar picker still serves it.
ALTER TABLE users
  ADD COLUMN auth_user_id TEXT UNIQUE REFERENCES auth_user (id) ON DELETE SET NULL,
  ADD COLUMN role VARCHAR(10) NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member'));

-- One-time links that attach a login to an existing profile. Only a sha256 hash of the
-- token is stored, so a database leak cannot be replayed as claim links.
CREATE TABLE profile_claims (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at    TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX profile_claims_user_id_idx ON profile_claims (user_id);
