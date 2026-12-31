-- One-off: the agency text and WhatsApp figures become overrides only (NULL = follow the plan).
--
-- Clears, per agency:
--   organization.monthly_sms_credit_limit      when it is 100 (the old column default) or equals its plan's smsMonthly
--   org_usage_limits.monthly_sendseven_msg_limit  when it equals its plan's whatsappMonthly
-- Every other figure is kept as a deliberate Super Admin override.
--
-- "Its plan" is plans.code = organization.plan, the same link the app uses. An agency whose plan code matches no plan
-- row is never treated as holding a plan copy (only the 100 rule applies to its text figure).
--
-- Run AFTER the schema change that drops NOT NULL and the default from organization.monthly_sms_credit_limit, and
-- together with the deploy: until it has run, every agency still holding 100 is read as having its own limit of 100.
-- Safe to run again. Note that a second run would also clear an override set since to exactly 100 or the plan's figure.
--
-- Not undone by this script: pending rows already in sms_credit_charge were worked out against the old limits.
-- Keep the preview output if you may want to restore a figure.

-- 1. Preview: what will be cleared. Run this on its own first.
SELECT 'texts' AS figure, o.id AS org_id, o.name, o.plan,
       o.monthly_sms_credit_limit AS current_value, p.allowances->>'smsMonthly' AS plan_value,
       CASE WHEN o.monthly_sms_credit_limit = 100 THEN 'old default' ELSE 'plan copy' END AS reason
  FROM organization o
  LEFT JOIN plans p ON p.code = o.plan
 WHERE o.monthly_sms_credit_limit = 100
    OR o.monthly_sms_credit_limit::text = p.allowances->>'smsMonthly'
UNION ALL
SELECT 'whatsapp', o.id, o.name, o.plan,
       l.monthly_sendseven_msg_limit, p.allowances->>'whatsappMonthly', 'plan copy'
  FROM org_usage_limits l
  JOIN organization o ON o.id = l.org_id
  JOIN plans p ON p.code = o.plan
 WHERE l.monthly_sendseven_msg_limit::text = p.allowances->>'whatsappMonthly'
 ORDER BY 1, 3;

-- 2. Apply.
BEGIN;

UPDATE organization o
   SET monthly_sms_credit_limit = NULL
 WHERE o.monthly_sms_credit_limit = 100
    OR EXISTS (
         SELECT 1 FROM plans p
          WHERE p.code = o.plan
            AND o.monthly_sms_credit_limit::text = p.allowances->>'smsMonthly'
       );

UPDATE org_usage_limits l
   SET monthly_sendseven_msg_limit = NULL, updated_at = NOW()
  FROM organization o
  JOIN plans p ON p.code = o.plan
 WHERE o.id = l.org_id
   AND l.monthly_sendseven_msg_limit::text = p.allowances->>'whatsappMonthly';

COMMIT;
