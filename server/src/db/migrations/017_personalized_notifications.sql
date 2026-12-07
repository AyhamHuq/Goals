-- Personalized notifications: every column the feature needs, added up front so the parallel
-- pieces of work never need a migration of their own. Defaults keep today's behaviour until the
-- app code reads them.

-- ── Members: their clock, timing, limits and per-category channels ──────────────────────────

ALTER TABLE users
  ADD COLUMN timezone              VARCHAR(64),   -- IANA name from the browser; NULL = APP_TIMEZONE
  ADD COLUMN smart_timing          BOOLEAN  NOT NULL DEFAULT TRUE,
  ADD COLUMN usual_log_hour        SMALLINT
    CONSTRAINT users_usual_log_hour_check CHECK (usual_log_hour BETWEEN 0 AND 23),
  ADD COLUMN quiet_start           SMALLINT NOT NULL DEFAULT 22
    CONSTRAINT users_quiet_start_check CHECK (quiet_start BETWEEN 0 AND 23),
  ADD COLUMN quiet_end             SMALLINT NOT NULL DEFAULT 7
    CONSTRAINT users_quiet_end_check CHECK (quiet_end BETWEEN 0 AND 23),
  ADD COLUMN daily_cap             SMALLINT NOT NULL DEFAULT 2
    CONSTRAINT users_daily_cap_check CHECK (daily_cap BETWEEN 1 AND 3),
  -- Overrides only, e.g. {"recap": {"push": true}}; the defaults live in code (notifications/categories.ts)
  ADD COLUMN notification_channels JSONB    NOT NULL DEFAULT '{}'::jsonb
    CONSTRAINT users_notification_channels_check CHECK (jsonb_typeof(notification_channels) = 'object'),
  ADD COLUMN reminders_paused_at   TIMESTAMPTZ;   -- set by the last step of the lapse journey, cleared by any log

-- ── Groups: defaults copied onto new members, and the group-wide switches ──────────────────

ALTER TABLE groups
  ADD COLUMN default_smart_timing   BOOLEAN  NOT NULL DEFAULT TRUE,
  ADD COLUMN default_quiet_start    SMALLINT NOT NULL DEFAULT 22
    CONSTRAINT groups_default_quiet_start_check CHECK (default_quiet_start BETWEEN 0 AND 23),
  ADD COLUMN default_quiet_end      SMALLINT NOT NULL DEFAULT 7
    CONSTRAINT groups_default_quiet_end_check CHECK (default_quiet_end BETWEEN 0 AND 23),
  ADD COLUMN share_finishes_enabled BOOLEAN  NOT NULL DEFAULT TRUE,
  ADD COLUMN weekly_recap_enabled   BOOLEAN  NOT NULL DEFAULT TRUE,
  -- Replaces the hard-coded 21:00 of the "day is about to close" reminder
  ADD COLUMN closeout_hour          SMALLINT NOT NULL DEFAULT 21
    CONSTRAINT groups_closeout_hour_check CHECK (closeout_hour BETWEEN 0 AND 23);

-- ── notification_log: every push and email, with a dedupe key instead of one-per-type-per-day ──

ALTER TABLE notification_log
  ALTER COLUMN notification_type TYPE VARCHAR(32),
  ADD COLUMN category      VARCHAR(16),
  ADD COLUMN channel       VARCHAR(8) NOT NULL DEFAULT 'push'
    CONSTRAINT notification_log_channel_check CHECK (channel IN ('push', 'email')),
  ADD COLUMN goal_id       UUID REFERENCES goals (id) ON DELETE SET NULL,
  ADD COLUMN status        VARCHAR(8) NOT NULL DEFAULT 'sent'
    CONSTRAINT notification_log_status_check CHECK (status IN ('queued', 'sent', 'skipped', 'failed')),
  ADD COLUMN deliver_after TIMESTAMPTZ,   -- queued sends (quiet hours, snooze) go out after this
  ADD COLUMN opened_at     TIMESTAMPTZ,   -- set when the notification is tapped
  ADD COLUMN payload       JSONB,         -- title, body, url, ... for a queued send
  ADD COLUMN dedupe_key    VARCHAR(160);

-- Existing rows: the old one-per-type-per-day key, and the category each type belongs to
UPDATE notification_log SET dedupe_key = notification_type || ':' || sent_for::text;
UPDATE notification_log SET category = CASE notification_type
  WHEN 'nudge' THEN 'family'
  WHEN 'reminder_closeout' THEN 'streak'
  ELSE 'pace'
END;

ALTER TABLE notification_log ALTER COLUMN dedupe_key SET NOT NULL;
ALTER TABLE notification_log DROP CONSTRAINT notification_log_user_id_notification_type_sent_for_key;
ALTER TABLE notification_log
  ADD CONSTRAINT notification_log_user_dedupe_key UNIQUE (user_id, dedupe_key);

CREATE INDEX notification_log_user_sent_idx ON notification_log (user_id, sent_at);
CREATE INDEX notification_log_queued_idx ON notification_log (deliver_after) WHERE status = 'queued';

-- ── progress_entries: "when does this member usually log" and "logged today, their time" ────

CREATE INDEX progress_entries_goal_created_idx ON progress_entries (goal_id, created_at);
