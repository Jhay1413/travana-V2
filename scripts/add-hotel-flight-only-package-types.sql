-- Adds the "Hotel Only" and "Flight Only" package types to the lookup table.
-- Safe to run more than once: a type is only inserted when no row with that
-- name (ignoring case and surrounding spaces) already exists.

-- 1. See what is there now.
SELECT id, name FROM package_type_table ORDER BY name;

-- 2. Add the two types if missing.
INSERT INTO package_type_table (name)
SELECT v.name
FROM (VALUES ('Hotel Only'), ('Flight Only')) AS v(name)
WHERE NOT EXISTS (
  SELECT 1 FROM package_type_table p
  WHERE lower(trim(p.name)) = lower(v.name)
);

-- 3. Confirm.
SELECT id, name FROM package_type_table
WHERE lower(trim(name)) IN ('hotel only', 'flight only');
