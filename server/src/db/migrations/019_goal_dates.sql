-- Goals get their own first and last day (see ARCHITECTURE.md, "Goal dates"). Until now a goal
-- belonged to one calendar month, period_key, and every date came from that.

-- ── Seasons ────────────────────────────────────────────────────────────────
-- A named stretch of days a group shares, like Ramadan. Admins set it once; the goals on it take
-- its dates and move when it moves.

CREATE TABLE seasons (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id    UUID NOT NULL REFERENCES groups (id) ON DELETE CASCADE,
  name        VARCHAR(60) NOT NULL,
  start_date  DATE NOT NULL,
  end_date    DATE NOT NULL,
  created_by  UUID REFERENCES users (id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT seasons_dates_in_order CHECK (end_date >= start_date)
);
CREATE UNIQUE INDEX seasons_name_idx ON seasons (group_id, lower(name));
CREATE INDEX seasons_group_dates_idx ON seasons (group_id, start_date);

-- ── goals: dates, schedule, season ─────────────────────────────────────────

ALTER TABLE goals
  ADD COLUMN start_date DATE,
  ADD COLUMN end_date   DATE,
  -- How the work is spread over the dates (GoalSchedule in services/goalPlan.ts); NULL = steady
  ADD COLUMN schedule   JSONB,
  -- Deleting a season leaves its goals with the dates they have
  ADD COLUMN season_id  UUID REFERENCES seasons (id) ON DELETE SET NULL;

-- Fills in whatever is missing, so code that only knows period_key keeps working: the previous
-- release after a rollback, and fixtures. period_key follows start_date from here on.
--
-- The API used to accept any two digits as a month. A goal with an impossible month (2026-13)
-- could never be shown; it falls back to the month it was created in, because a failed migration
-- would keep the server from starting.
CREATE FUNCTION goals_fill_dates() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.start_date IS NULL THEN
    NEW.start_date := CASE
      WHEN NEW.period_key ~ '^[0-9]{4}-(0[1-9]|1[0-2])$' AND NEW.period_key >= '0001-01'
        THEN (NEW.period_key || '-01')::date
      ELSE date_trunc('month', COALESCE(NEW.created_at, NOW()))::date
    END;
  END IF;
  IF NEW.end_date IS NULL THEN
    NEW.end_date := (date_trunc('month', NEW.start_date) + INTERVAL '1 month - 1 day')::date;
  END IF;
  NEW.period_key := to_char(NEW.start_date, 'YYYY-MM');
  RETURN NEW;
END;
$$;

CREATE TRIGGER goals_fill_dates
  BEFORE INSERT OR UPDATE OF start_date, end_date ON goals
  FOR EACH ROW EXECUTE FUNCTION goals_fill_dates();

-- Backfill through the trigger: every goal becomes the month it already was
UPDATE goals SET start_date = NULL;

ALTER TABLE goals
  ALTER COLUMN start_date SET NOT NULL,
  ALTER COLUMN end_date SET NOT NULL,
  ADD CONSTRAINT goals_dates_in_order CHECK (end_date >= start_date);

CREATE INDEX idx_goals_user_dates ON goals (user_id, end_date, start_date);
CREATE INDEX idx_goals_season ON goals (season_id) WHERE season_id IS NOT NULL;
