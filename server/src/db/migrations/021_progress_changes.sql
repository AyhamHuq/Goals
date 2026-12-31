-- Entries of a latest-reading goal can be logged as a change ("500 calories down") instead of a
-- reading. A change keeps what was typed in logged_value (signed) and logged_unit; `value` is still
-- the reading it leads to, worked out by services/readingChain.ts, so everything that reads `value`
-- treats both alike.
ALTER TABLE progress_entries ADD COLUMN is_change BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE progress_entries
  ADD CONSTRAINT progress_entries_change_has_amount
  CHECK (NOT is_change OR (logged_value IS NOT NULL AND logged_unit IS NOT NULL));

-- Two decimals of a pound are 35 calories: too coarse to add small changes up
ALTER TABLE progress_entries ALTER COLUMN value TYPE NUMERIC(12,4);
