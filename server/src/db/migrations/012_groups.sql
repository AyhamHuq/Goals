-- Groups become self-service: every group gets an invite code, and people who are not in a
-- group yet can ask to join one. A person has no `users` row until they create a group or an
-- admin approves them, so users.group_id stays NOT NULL.

-- 8 characters from an unambiguous alphabet (no 0/O/1/I/L). The app generates codes with
-- crypto.randomInt; this function backfills existing groups and is the column default, so
-- inserts that do not name a code (the seeds) still get one.
CREATE FUNCTION generate_invite_code() RETURNS VARCHAR(12) AS $$
  SELECT string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 1 + (get_byte(b.bytes, i) % 31), 1), '')
  FROM (SELECT decode(replace(gen_random_uuid()::text, '-', ''), 'hex') AS bytes) b,
       generate_series(0, 7) AS i
$$ LANGUAGE sql VOLATILE;

ALTER TABLE groups
  ADD COLUMN invite_code VARCHAR(12),
  ADD COLUMN created_by UUID REFERENCES users (id) ON DELETE SET NULL;

-- A per-row volatile call, so every existing group gets its own code
UPDATE groups SET invite_code = generate_invite_code();

ALTER TABLE groups
  ALTER COLUMN invite_code SET DEFAULT generate_invite_code(),
  ALTER COLUMN invite_code SET NOT NULL,
  ADD CONSTRAINT groups_invite_code_key UNIQUE (invite_code);

CREATE TABLE group_join_requests (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id       UUID NOT NULL REFERENCES groups (id) ON DELETE CASCADE,
  auth_user_id   TEXT NOT NULL REFERENCES auth_user (id) ON DELETE CASCADE,
  display_name   VARCHAR(100) NOT NULL,
  status         VARCHAR(10) NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  linked_user_id UUID REFERENCES users (id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  decided_at     TIMESTAMPTZ,
  decided_by     UUID REFERENCES users (id) ON DELETE SET NULL
);

-- One open request per login at a time (re-requesting after a decision is fine)
CREATE UNIQUE INDEX group_join_requests_one_pending_idx
  ON group_join_requests (auth_user_id) WHERE status = 'pending';
CREATE INDEX group_join_requests_group_idx ON group_join_requests (group_id, status);
