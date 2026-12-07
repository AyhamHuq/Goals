-- Reporting view for personalized notifications: how many pushes and emails go out, of which
-- kind, to how many members, and how many are opened. For the Product usage dashboard.
--
-- Same privacy rule as migration 016 (read it first): ids (UUIDs), timestamps, dates, flags and
-- short categorical values only. Never the title, body, URL or the rest of the payload, a push
-- endpoint, an email address, a goal id (a goal's title would be one join away) or `sent_by`
-- (which admin nudged whom). `user_id` is the same member id the other reporting views carry.
--
-- One row per notification_log row, so Grafana buckets by its own time range and zone. Rows kept
-- for a dedupe key only (a member's switch was off) are not written by the dispatcher, so there is
-- nothing to filter out here.
--
-- Adds a view only; the `grafana_ro` login reads it through the same schema grant as the others
-- (ensureReportingRole grants SELECT on every table and view in `reporting` at each start).

CREATE VIEW reporting.notifications AS
SELECT
  nl.sent_at AS created_at,
  nl.sent_for AS day,
  nl.user_id,
  u.group_id,
  nl.notification_type,
  nl.category,
  nl.channel,
  nl.status,
  (nl.opened_at IS NOT NULL) AS opened
FROM notification_log nl
JOIN users u ON u.id = nl.user_id;

COMMENT ON VIEW reporting.notifications IS
  'One row per push or email: when, which member, kind, category, channel, status (queued, sent, skipped, failed) and whether it was opened. day is the member''s local date. No title, body, URL, endpoint, address or goal.';
