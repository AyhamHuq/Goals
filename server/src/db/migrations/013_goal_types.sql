-- Goal types move out of the client and into the database. A type is a category plus the units it
-- can be tracked in and the exchange rates between them (see ARCHITECTURE.md, "Goal types").
--
-- The old, hardcoded equivalencies (juz, kg, steps, lectures <-> hours ...) are retired on purpose:
-- backfilled units carry no rate (to_base NULL) except each category's main unit (to_base 1).
-- Each group defines its own rates from here on.

-- ── categories.goal_type ───────────────────────────────────────────────────

ALTER TABLE categories
  ADD COLUMN goal_type VARCHAR(15) NOT NULL DEFAULT 'accumulation'
    CHECK (goal_type IN ('accumulation', 'measurement'));

UPDATE categories c
SET goal_type = 'measurement'
WHERE c.name = 'Weight Loss'
   OR EXISTS (SELECT 1 FROM goals g WHERE g.category_id = c.id AND g.goal_type = 'measurement');

-- ── categories.icon: emoji -> icon key ─────────────────────────────────────
-- Matched on the first character only, so the emoji with or without its variation selector
-- (U+FE0F) both map. 9878 = scales, 127947 = weight lifter, 128214 = open book, 128332 = mosque,
-- 128188 = briefcase, 128218 = books, 127891 = graduation cap, 10084 = heart, 129496 = lotus pose.

UPDATE categories
SET icon = CASE left(icon, 1)
  WHEN chr(9878)   THEN 'scale'
  WHEN chr(127947) THEN 'pulse'
  WHEN chr(128214) THEN 'speech'
  WHEN chr(128332) THEN 'book'
  WHEN chr(128188) THEN 'case'
  WHEN chr(128218) THEN 'bookmark'
  WHEN chr(127891) THEN 'cap'
  WHEN chr(10084)  THEN 'heart'
  WHEN chr(129496) THEN 'leaf'
  ELSE 'star'
END;

-- ── category_units ─────────────────────────────────────────────────────────
-- to_base is "how many main units one of this unit is"; the main unit is 1. NULL only for legacy
-- units that have no rate yet (an admin can set one later).

CREATE TABLE category_units (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id UUID NOT NULL REFERENCES categories (id) ON DELETE CASCADE,
  name        VARCHAR(50) NOT NULL,
  to_base     NUMERIC CHECK (to_base IS NULL OR to_base > 0),
  is_main     BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order  SMALLINT NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT category_units_main_is_base CHECK (NOT is_main OR COALESCE(to_base, 0) = 1)
);

CREATE UNIQUE INDEX category_units_name_idx ON category_units (category_id, lower(name));
-- Exactly one main unit per category (at most one here; the app always creates one)
CREATE UNIQUE INDEX category_units_one_main_idx ON category_units (category_id) WHERE is_main;
CREATE INDEX category_units_category_idx ON category_units (category_id, sort_order);

-- ── Backfill, so that no existing goal is orphaned ─────────────────────────
-- 1. Each category gets the distinct units its goals use (case-insensitive, keeping the most
--    common spelling).
-- 2. The main unit is the category's default unit if it is among them, otherwise the most-used
--    one. It gets to_base 1 and sort_order 0; every other unit gets to_base NULL.

WITH spellings AS (
  SELECT g.category_id, btrim(g.unit) AS spelling, lower(btrim(g.unit)) AS unit_key, COUNT(*) AS n
  FROM goals g
  WHERE g.category_id IS NOT NULL AND btrim(g.unit) <> ''
  GROUP BY g.category_id, btrim(g.unit)
),
used_units AS (
  SELECT category_id, unit_key,
         (array_agg(spelling ORDER BY n DESC, spelling))[1] AS name,
         SUM(n) AS uses
  FROM spellings
  GROUP BY category_id, unit_key
),
default_units (category_name, unit) AS (
  VALUES ('Weight Loss', 'lbs'),
         ('Fitness', 'minutes'),
         ('Arabic Learning', 'lectures'),
         ('Quran', 'pages'),
         ('Professional Learning', 'hours'),
         ('Health', 'days'),
         ('Reading', 'pages'),
         ('Learning', 'minutes'),
         ('Mindfulness', 'minutes')
),
ranked AS (
  SELECT u.category_id, u.name,
         ROW_NUMBER() OVER (
           PARTITION BY u.category_id
           ORDER BY (d.unit IS NOT NULL AND lower(d.unit) = u.unit_key) DESC, u.uses DESC, u.name
         ) AS pos
  FROM used_units u
  JOIN categories c ON c.id = u.category_id
  LEFT JOIN default_units d ON lower(d.category_name) = lower(c.name)
)
INSERT INTO category_units (category_id, name, to_base, is_main, sort_order)
SELECT category_id, name,
       CASE WHEN pos = 1 THEN 1 ELSE NULL END,
       pos = 1,
       (pos - 1)::smallint
FROM ranked;

-- 3. A category none of whose goals gave it a unit gets just its default main unit (when it has one)
INSERT INTO category_units (category_id, name, to_base, is_main, sort_order)
SELECT c.id, d.unit, 1, TRUE, 0
FROM categories c
JOIN (VALUES ('Weight Loss', 'lbs'),
             ('Fitness', 'minutes'),
             ('Arabic Learning', 'lectures'),
             ('Quran', 'pages'),
             ('Professional Learning', 'hours'),
             ('Health', 'days'),
             ('Reading', 'pages'),
             ('Learning', 'minutes'),
             ('Mindfulness', 'minutes')) AS d (category_name, unit)
  ON lower(d.category_name) = lower(c.name)
WHERE NOT EXISTS (SELECT 1 FROM category_units cu WHERE cu.category_id = c.id);
