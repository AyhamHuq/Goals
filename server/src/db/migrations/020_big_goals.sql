-- Big goals: something a member works toward that is not logged itself ("Run a sub-20 5K"). It can
-- have smaller goals under it, which are ordinary goals, or none and just be kept in sight. Nothing
-- about pace, averages, streaks or reminders reads this table.

CREATE TABLE big_goals (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title       VARCHAR(120) NOT NULL CONSTRAINT big_goals_title CHECK (btrim(title) <> ''),
  note        VARCHAR(300),
  target_date DATE,
  achieved_on DATE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_big_goals_user ON big_goals (user_id, created_at);

-- Deleting a big goal keeps its smaller goals. The service keeps both to the same owner.
ALTER TABLE goals ADD COLUMN big_goal_id UUID REFERENCES big_goals(id) ON DELETE SET NULL;

CREATE INDEX idx_goals_big_goal ON goals (big_goal_id) WHERE big_goal_id IS NOT NULL;
