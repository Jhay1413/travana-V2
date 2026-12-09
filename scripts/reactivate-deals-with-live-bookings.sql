-- Re-activates deals (transaction rows) that are switched off but hold a LIVE booking.
--
-- Why: marking a quote (or an enquiry) as lost switches its deal off (transaction.is_active = false).
-- Before the fix, a booking made on that deal afterwards left the deal switched off, so the live
-- booking dropped out of the pipeline and out of every deal-scoped screen. New bookings now switch
-- the deal back on by themselves; this script repairs the rows that were already affected.
--
-- A "live" booking is one that is not LOST (a NULL status counts as live) and is not switched off
-- (booking_table.is_active NULL or true). Test deals (is_test = true) are left alone.
--
-- Only transaction.is_active is changed. Nothing else is touched: not the deal's status, not the
-- booking, not the lost quote (the quote stays lost).
--
-- Safe to run more than once: after the first run step 1 returns no rows and step 2 updates none.
-- Run it yourself, in this order, and read step 1 before running step 2.

-- 1. LIST: the deals that would be re-activated, with their booking and agent.
SELECT
  t.id            AS transaction_id,
  t.status        AS deal_status,
  t.is_active     AS deal_is_active,
  t.org_id,
  t.user_id       AS agent_id,
  b.id            AS booking_id,
  b.hays_ref,
  b.booking_status,
  b.is_active     AS booking_is_active,
  b.date_created  AS booked_at
FROM transaction t
JOIN booking_table b ON b.transaction_id = t.id
WHERE t.is_active IS NOT TRUE
  AND COALESCE(t.is_test, false) = false
  AND (b.is_active IS NULL OR b.is_active = true)
  AND (b.booking_status IS NULL OR b.booking_status <> 'LOST')
ORDER BY b.date_created DESC;

-- 2. REACTIVATE: switch those deals back on. RETURNING shows exactly what changed.
UPDATE transaction t
SET is_active = true
WHERE t.is_active IS NOT TRUE
  AND COALESCE(t.is_test, false) = false
  AND EXISTS (
    SELECT 1
    FROM booking_table b
    WHERE b.transaction_id = t.id
      AND (b.is_active IS NULL OR b.is_active = true)
      AND (b.booking_status IS NULL OR b.booking_status <> 'LOST')
  )
RETURNING t.id AS transaction_id, t.status AS deal_status, t.is_active AS deal_is_active;

-- 3. CONFIRM: should return no rows.
SELECT t.id
FROM transaction t
JOIN booking_table b ON b.transaction_id = t.id
WHERE t.is_active IS NOT TRUE
  AND COALESCE(t.is_test, false) = false
  AND (b.is_active IS NULL OR b.is_active = true)
  AND (b.booking_status IS NULL OR b.booking_status <> 'LOST');
