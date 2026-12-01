-- Manage group: the admin panel inside the app (insights, challenges, reminders, export).
-- Adds columns and tables only; existing behaviour is unchanged until the app code uses them.

-- ── Reminders: group defaults for new members, and the optional close-out nudge ─────────────

ALTER TABLE groups
  ADD COLUMN reminder_default_enabled  BOOLEAN  NOT NULL DEFAULT TRUE,
  ADD COLUMN reminder_default_hour     SMALLINT NOT NULL DEFAULT 20
    CONSTRAINT groups_reminder_default_hour_check CHECK (reminder_default_hour BETWEEN 0 AND 23),
  ADD COLUMN closeout_reminder_enabled BOOLEAN  NOT NULL DEFAULT FALSE;

-- users.reminder_hour has existed since migration 004 (default 20) but nothing used it
ALTER TABLE users
  ADD CONSTRAINT users_reminder_hour_check CHECK (reminder_hour BETWEEN 0 AND 23);

-- ── Challenges: who made which decision ─────────────────────────────────────────────────────

ALTER TABLE gift_card_challenges
  ADD COLUMN created_by    UUID REFERENCES users (id) ON DELETE SET NULL,
  ADD COLUMN leader_set_by UUID REFERENCES users (id) ON DELETE SET NULL,
  ADD COLUMN leader_set_at TIMESTAMPTZ,
  ADD COLUMN awarded_by    UUID REFERENCES users (id) ON DELETE SET NULL;

-- Every leader change, so the export can show them
CREATE TABLE challenge_leader_changes (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  challenge_id UUID NOT NULL REFERENCES gift_card_challenges (id) ON DELETE CASCADE,
  leader_id    UUID REFERENCES users (id) ON DELETE SET NULL,
  leader_name  VARCHAR(100) NOT NULL,
  set_by       UUID REFERENCES users (id) ON DELETE SET NULL,
  set_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX challenge_leader_changes_challenge_idx
  ON challenge_leader_changes (challenge_id, set_at);

-- ── Nudges reuse notification_log (type 'nudge'); UNIQUE(user_id, type, sent_for) = once a day ──

ALTER TABLE notification_log
  ADD COLUMN sent_by UUID REFERENCES users (id) ON DELETE SET NULL;
CREATE INDEX notification_log_day_idx ON notification_log (sent_for, notification_type);

-- ── Export history (settings only; the files are rebuilt on download) ───────────────────────

CREATE TABLE group_exports (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id    UUID NOT NULL REFERENCES groups (id) ON DELETE CASCADE,
  created_by  UUID REFERENCES users (id) ON DELETE SET NULL,
  files       TEXT[] NOT NULL
    CONSTRAINT group_exports_files_check
    CHECK (cardinality(files) BETWEEN 1 AND 4 AND files <@ ARRAY['activity', 'goals', 'weekly', 'challenges']),
  range_label VARCHAR(40) NOT NULL,
  from_date   DATE,                 -- NULL = from the beginning
  to_date     DATE NOT NULL,        -- pinned, so a re-download covers the same days
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT group_exports_range_check CHECK (from_date IS NULL OR from_date <= to_date)
);
CREATE INDEX group_exports_group_idx ON group_exports (group_id, created_at DESC);
