-- Goal types and units can be proposed by members and approved (or rejected) by the group admin,
-- the same way join requests are (see ARCHITECTURE.md, "Goal types & approval").
--
-- Existing rows are all 'approved': nothing that works today needs a decision.

-- ── categories: approval state ─────────────────────────────────────────────

ALTER TABLE categories
  ADD COLUMN status        VARCHAR(10) NOT NULL DEFAULT 'approved'
    CONSTRAINT categories_status_check CHECK (status IN ('pending', 'approved', 'rejected')),
  ADD COLUMN proposed_by   UUID REFERENCES users (id) ON DELETE SET NULL,
  ADD COLUMN decided_by    UUID REFERENCES users (id) ON DELETE SET NULL,
  ADD COLUMN decided_at    TIMESTAMPTZ,
  ADD COLUMN decision_note VARCHAR(300);

-- A rejected type keeps its name, but must not block someone proposing it again. Names are also
-- case-insensitive from now on ("swimming" is "Swimming").
ALTER TABLE categories DROP CONSTRAINT IF EXISTS categories_group_id_name_key;
CREATE UNIQUE INDEX categories_group_name_idx
  ON categories (group_id, lower(name)) WHERE status <> 'rejected';

-- The admin's inbox: pending types of a group
CREATE INDEX categories_pending_idx ON categories (group_id) WHERE status = 'pending';

-- ── category_units: approval state ─────────────────────────────────────────

ALTER TABLE category_units
  ADD COLUMN status        VARCHAR(10) NOT NULL DEFAULT 'approved'
    CONSTRAINT category_units_status_check CHECK (status IN ('pending', 'approved', 'rejected')),
  ADD COLUMN proposed_by   UUID REFERENCES users (id) ON DELETE SET NULL,
  ADD COLUMN decided_by    UUID REFERENCES users (id) ON DELETE SET NULL,
  ADD COLUMN decided_at    TIMESTAMPTZ,
  ADD COLUMN decision_note VARCHAR(300);

-- Same idea as the type names; the index keeps its 013 name
DROP INDEX category_units_name_idx;
CREATE UNIQUE INDEX category_units_name_idx
  ON category_units (category_id, lower(name)) WHERE status <> 'rejected';

CREATE INDEX category_units_pending_idx ON category_units (category_id) WHERE status = 'pending';

-- ── goals: waiting for (or refused) approval ───────────────────────────────
-- 'pending': the goal's type or unit is waiting for an admin. It shows on its owner's Today, but
--            cannot be logged and stays out of the group view.
-- 'rejected': the type or unit was not approved. The owner moves the goal to an approved type, or
--            deletes it.

ALTER TABLE goals
  ADD COLUMN status VARCHAR(10) NOT NULL DEFAULT 'active'
    CONSTRAINT goals_status_check CHECK (status IN ('active', 'pending', 'rejected'));

CREATE INDEX goals_not_active_idx ON goals (category_id) WHERE status <> 'active';
