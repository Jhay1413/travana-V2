-- =============================================================================
-- cleanup-destination-variants.sql
--
-- Second pass after cleanup-country-data.sql. Import Deal saved the same place
-- under several spellings, so one destination exists many times and its
-- resorts are listed twice ("Aghios Nikolaos" under both "Crete" and
-- "Crete (Heraklion Area)").
--
-- This script folds each variant into the plain destination and then merges
-- the resorts that end up with the same name inside one destination.
--
-- Nothing a quote or booking points at is deleted. Quotes and bookings link to
-- a hotel by id, and no hotel is deleted or merged here: a hotel only moves to
-- the kept copy of its resort.
--
-- What counts as a variant (the full list is in _dest_fold below):
--   - an airport or area added:   "Crete (Heraklion Area)" -> Crete,
--                                 "Dalaman Area" -> Dalaman
--   - a full address as the name: "Costa Adeje, Tenerife, Canary Islands,
--                                 Spain" -> Tenerife
--   - a misspelling:              "Gran Canarias" -> Gran Canaria,
--                                 "Sharm El Shiek" -> Sharm El Sheikh
--
-- What it changes, in order:
--   1. Folds each listed variant that exists (64 on 9 Dec 2026) into its plain
--      destination: resorts and enquiry
--      links are repointed, then the variant row is deleted.
--   2. Renames two variants that have no plain copy to fold into:
--      "Montenegro (Dubrovnik Airport)" -> "Montenegro" and
--      "Ras Al Khaimah, United Arab Emirates" -> "Ras Al Khaimah".
--   3. Merges resorts with the same name inside one destination (the copy with
--      the most hotels is kept). Hotels and enquiry links are repointed.
--
-- What it deliberately leaves alone:
--   - a resort saved as a destination ("Benidorm" next to Costa Blanca,
--     "Marmaris" next to Dalaman, "Albufeira" next to Algarve, ...)
--   - rows that are simply wrong ("Your Holiday Itinerary", "Bedroom", "Man",
--     "test", ...)
--   - resort names that differ by spelling ("Hersonissos" / "Herssonisos")
--   - same-named hotels inside one resort
--   Those need a person to decide and are listed separately.
--
-- Expected on production (dry run on a copy of the data, 9 Dec 2026):
-- destinations 402 -> 338, resorts 967 -> 891, hotels 3697 -> 3697 (unchanged).
-- A variant that is no longer there under the listed name is simply skipped.
--
-- It runs in one transaction and prints counts before and after. Any error
-- rolls everything back. It is safe to run twice: the second run changes
-- nothing.
--
-- THE LAST LINE IS "ROLLBACK": as written, the script changes nothing and only
-- shows what it would do. Read the output, then change the last line to COMMIT
-- and run it again to save.
-- =============================================================================

BEGIN;

-- Variant destination -> the plain destination it folds into, per country.
CREATE TEMP TABLE _dest_fold (country text NOT NULL, variant text NOT NULL, target text NOT NULL, PRIMARY KEY (country, variant)) ON COMMIT DROP;
INSERT INTO _dest_fold (country, variant, target) VALUES
  -- Bulgaria
  ('Bulgaria', 'Bourgas Area', 'Bourgas'),
  ('Bulgaria', 'Pomorie, Bourgas Region, Bulgaria', 'Bourgas'),
  -- Cyprus
  ('Cyprus', 'Cyprus (Larnaca Airport)', 'Cyprus'),
  ('Cyprus', 'Cyprus (Paphos Airport)', 'Cyprus'),
  ('Cyprus', 'Paphos, Paphos Area, Cyprus', 'Paphos'),
  ('Cyprus', 'Protaras, Larnaca Area, Cyprus', 'Protaras'),
  -- Egypt
  ('Egypt', 'Hurghada Area', 'Hurghada'),
  ('Egypt', 'Hurghada, Egypt', 'Hurghada'),
  ('Egypt', 'Sharm El Sheikh, Egypt', 'Sharm El Sheikh'),
  ('Egypt', 'Sharm El Shiek', 'Sharm El Sheikh'),
  -- France
  ('France', 'South of France (Bergerac Airport)', 'South of France'),
  -- Greece
  ('Greece', 'Crete (Chania Area)', 'Crete'),
  ('Greece', 'Crete (Heraklion Area)', 'Crete'),
  ('Greece', 'Elounda, Heraklion area, Crete, Greece', 'Crete'),
  ('Greece', 'Rethymnon, Rethymnon area, Crete, Greece', 'Crete'),
  ('Greece', 'Stalis, Heraklion area, Crete, Greece', 'Crete'),
  ('Greece', 'Ialyssos, Rhodes, South Aegean Islands, Greece', 'Rhodes'),
  ('Greece', 'Ixia, Rhodes, South Aegean Islands, Greece', 'Rhodes'),
  ('Greece', 'Kremasti, Rhodes, South Aegean Islands, Greece', 'Rhodes'),
  ('Greece', 'Kalamaki, Zante, Ionian Islands, Greece', 'Zante'),
  ('Greece', 'Laganas, Zante, Ionian Islands, Greece', 'Zante'),
  ('Greece', 'Limni Keriou, Zante, Ionian Islands, Greece', 'Zante'),
  ('Greece', 'Psalidi, Kos, South Aegean Islands, Greece', 'Kos'),
  ('Greece', 'Tingaki, Kos, South Aegean Islands, Greece', 'Kos'),
  ('Greece', 'Sidari, Corfu, Ionian Islands, Greece', 'Corfu'),
  -- Italy
  ('Italy', 'Rome Area', 'Rome'),
  ('Italy', 'Rome, Italy', 'Rome'),
  ('Italy', 'Sicily (Catania Airport)', 'Sicily'),
  ('Italy', 'Garda, Lake Garda, Italy', 'Lake Garda'),
  -- Malta
  ('Malta', 'Mellieha Bay, Malta', 'Malta'),
  ('Malta', 'St Pauls Bay', 'St Paul''s Bay'),
  -- Mexico
  ('Mexico', 'Mexico - Caribbean Coast', 'Mexico Caribbean Coast'),
  -- Morocco
  ('Morocco', 'Marrakech Area', 'Marrakech'),
  -- Portugal
  ('Portugal', 'The Algarve', 'Algarve'),
  -- Spain
  ('Spain', 'Corralejo, Fuerteventura, Canary Islands, Spain', 'Fuerteventura'),
  ('Spain', 'Costa Adeje, Tenerife, Canary Islands, Spain', 'Tenerife'),
  ('Spain', 'Playa Paraiso, Tenerife, Canary Islands, Spain', 'Tenerife'),
  ('Spain', 'Puerto de Santiago, Tenerife, Canary Islands, Spain', 'Tenerife'),
  ('Spain', 'Costa Teguise, Lanzarote, Canary Islands, Spain', 'Lanzarote'),
  ('Spain', 'Playa Blanca, Lanzarote, Canary Islands, Spain', 'Lanzarote'),
  ('Spain', 'Es Cana, Ibiza, Balearic Islands, Spain', 'Ibiza'),
  ('Spain', 'Playa d''en Bossa, Ibiza, Balearic Islands, Spain', 'Ibiza'),
  ('Spain', 'San Antonio Bay, Ibiza, Balearic Islands, Spain', 'Ibiza'),
  ('Spain', 'San Antonio, Ibiza, Balearic Islands, Spain', 'Ibiza'),
  ('Spain', 'Santa Eulalia, Ibiza, Balearic Islands, Spain', 'Ibiza'),
  ('Spain', 'Estepona, Costa del Sol, Andalucia, Spain', 'Costa Del Sol'),
  ('Spain', 'Fuengirola, Costa del Sol, Andalucia, Spain', 'Costa Del Sol'),
  ('Spain', 'Malaga, Costa del Sol, Andalucia, Spain', 'Costa Del Sol'),
  ('Spain', 'Marbella, Costa del Sol, Andalucia, Spain', 'Costa Del Sol'),
  ('Spain', 'Pineda de Mar, Costa Brava, Catalonia, Spain', 'Costa Brava'),
  ('Spain', 'Porto Cristo, Majorca, Balearic Islands, Spain', 'Majorca'),
  ('Spain', 'Sa Coma, Majorca, Balearic Islands, Spain', 'Majorca'),
  ('Spain', 'Gran Canarias', 'Gran Canaria'),
  ('Spain', 'Costa Daurada', 'Costa Dorada'),
  -- Thailand
  ('Thailand', 'Khao Lak, Thailand', 'Khao Lak'),
  ('Thailand', 'Patong Beach, Phuket, Thailand', 'Phuket'),
  -- Tunisia
  ('Tunisia', 'Hammamet, Tunisia', 'Hammamet'),
  ('Tunisia', 'Port El Kantaoui, Tunisia', 'Port El Kantaoui'),
  ('Tunisia', 'Tunisia Area', 'Tunisia'),
  -- Turkey
  ('Turkey', 'Antalya Area', 'Antalya'),
  ('Turkey', 'Dalaman Area', 'Dalaman'),
  ('Turkey', 'Izmir Area', 'Izmir'),
  ('Turkey', 'Didim - Bodrum Area', 'Bodrum'),
  -- USA
  ('USA', 'New York City NY', 'New York'),
  -- United Arab Emirates
  ('United Arab Emirates', 'Dubai, United Arab Emirates', 'Dubai'),
  ('United Arab Emirates', 'Dubai+%28All+Resorts%29', 'Dubai'),
  -- United Kingdom
  ('United Kingdom', 'Northern Island', 'Northern Ireland');

-- Variants with no plain copy: renamed instead of folded.
CREATE TEMP TABLE _dest_rename (country text NOT NULL, old_name text NOT NULL, new_name text NOT NULL, PRIMARY KEY (country, old_name)) ON COMMIT DROP;
INSERT INTO _dest_rename (country, old_name, new_name) VALUES
  ('Montenegro', 'Montenegro (Dubrovnik Airport)', 'Montenegro'),
  ('United Arab Emirates', 'Ras Al Khaimah, United Arab Emirates', 'Ras Al Khaimah');

-- Guard: every fold target must exist exactly once in its country, or nothing runs.
DO $$
DECLARE
  problem text;
BEGIN
  SELECT string_agg(t.country || ' / ' || t.target || ' (' || t.n || ' rows)', ', ')
    INTO problem
    FROM (
      SELECT f.country, f.target,
             (SELECT count(*)
                FROM destination_table d
                JOIN country_table c ON c.id = d.country_id
               WHERE c.country_name = f.country AND d.name = f.target) AS n
        FROM (SELECT DISTINCT country, target FROM _dest_fold) f
    ) t
   WHERE t.n <> 1;
  IF problem IS NOT NULL THEN
    RAISE EXCEPTION 'Target destination missing or duplicated: %', problem;
  END IF;
END $$;

-- Before.
SELECT 'before' AS stage,
       (SELECT count(*) FROM destination_table)       AS destinations,
       (SELECT count(*) FROM resorts_table)           AS resorts,
       (SELECT count(*) FROM accomodation_list_table) AS hotels;

-- ---------------------------------------------------------------------------
-- 1. Fold each variant into its plain destination
-- ---------------------------------------------------------------------------
CREATE TEMP TABLE _dest_merge ON COMMIT DROP AS
SELECT l.id AS loser_id, k.id AS keeper_id
  FROM _dest_fold f
  JOIN country_table c     ON c.country_name = f.country
  JOIN destination_table l ON l.country_id = c.id AND l.name = f.variant
  JOIN destination_table k ON k.country_id = c.id AND k.name = f.target
 WHERE l.id <> k.id;

-- What is being folded (for review).
SELECT c.country_name AS country, l.name AS variant, k.name AS folds_into,
       (SELECT count(*) FROM resorts_table r WHERE r.destination_id = l.id) AS resorts_moved
  FROM _dest_merge m
  JOIN destination_table l ON l.id = m.loser_id
  JOIN destination_table k ON k.id = m.keeper_id
  JOIN country_table c ON c.id = k.country_id
 ORDER BY 1, 3, 2;

-- Keep a "type" that only the variant carried.
UPDATE destination_table k
   SET type = l.type
  FROM _dest_merge m
  JOIN destination_table l ON l.id = m.loser_id
 WHERE k.id = m.keeper_id AND k.type IS NULL AND l.type IS NOT NULL;

UPDATE resorts_table r SET destination_id = m.keeper_id FROM _dest_merge m WHERE r.destination_id = m.loser_id;

UPDATE enquiry_destination e SET destination_id = m.keeper_id FROM _dest_merge m WHERE e.destination_id = m.loser_id;
-- An enquiry that listed both the variant and the plain destination now lists it twice: keep one.
DELETE FROM enquiry_destination a
 USING enquiry_destination b
 WHERE a.enquiry_id = b.enquiry_id
   AND a.destination_id = b.destination_id
   AND a.ctid > b.ctid
   AND a.destination_id IN (SELECT keeper_id FROM _dest_merge);

DELETE FROM destination_table d USING _dest_merge m WHERE d.id = m.loser_id;

-- ---------------------------------------------------------------------------
-- 2. Rename the variants that have no plain copy
-- ---------------------------------------------------------------------------
UPDATE destination_table d
   SET name = r.new_name
  FROM _dest_rename r
  JOIN country_table c ON c.country_name = r.country
 WHERE d.country_id = c.id
   AND d.name = r.old_name
   AND NOT EXISTS (SELECT 1 FROM destination_table x WHERE x.country_id = c.id AND x.name = r.new_name);

-- ---------------------------------------------------------------------------
-- 3. Merge resorts with the same name inside one destination
--    Kept copy: most hotels, then lowest id. Hotels keep their ids.
-- ---------------------------------------------------------------------------
CREATE TEMP TABLE _resort_merge ON COMMIT DROP AS
SELECT s.id AS loser_id, s.keeper_id
  FROM (
    SELECT r.id,
           first_value(r.id) OVER (
             PARTITION BY r.destination_id, lower(btrim(r.name))
             ORDER BY (SELECT count(*) FROM accomodation_list_table a WHERE a.resorts_id = r.id) DESC,
                      r.id
           ) AS keeper_id
      FROM resorts_table r
     WHERE r.destination_id IS NOT NULL
  ) s
 WHERE s.id <> s.keeper_id;

UPDATE accomodation_list_table a SET resorts_id = m.keeper_id FROM _resort_merge m WHERE a.resorts_id = m.loser_id;

UPDATE enquiry_resorts e SET resorts_id = m.keeper_id FROM _resort_merge m WHERE e.resorts_id = m.loser_id;
DELETE FROM enquiry_resorts a
 USING enquiry_resorts b
 WHERE a.enquiry_id = b.enquiry_id
   AND a.resorts_id = b.resorts_id
   AND a.ctid > b.ctid
   AND a.resorts_id IN (SELECT keeper_id FROM _resort_merge);

DELETE FROM resorts_table r USING _resort_merge m WHERE r.id = m.loser_id;

-- ---------------------------------------------------------------------------
-- After
-- ---------------------------------------------------------------------------
SELECT 'after' AS stage,
       (SELECT count(*) FROM destination_table)       AS destinations,
       (SELECT count(*) FROM resorts_table)           AS resorts,
       (SELECT count(*) FROM accomodation_list_table) AS hotels;

-- Variants from the list that are still there (expected: none).
SELECT c.country_name AS country, d.name AS variant_still_present
  FROM destination_table d
  JOIN country_table c ON c.id = d.country_id
  JOIN _dest_fold f ON f.country = c.country_name AND f.variant = d.name
 ORDER BY 1, 2;

-- Same-named resorts left inside one destination (expected: none).
SELECT d.name AS destination, lower(btrim(r.name)) AS resort, count(*) AS copies
  FROM resorts_table r
  JOIN destination_table d ON d.id = r.destination_id
 GROUP BY d.id, d.name, lower(btrim(r.name))
HAVING count(*) > 1
 ORDER BY 1, 2;

-- Resort names still listed under more than one destination of a country.
-- These are the cases left for a person to decide.
SELECT c.country_name AS country, min(r.name) AS resort,
       string_agg(d.name, '  /  ' ORDER BY d.name) AS listed_under
  FROM resorts_table r
  JOIN destination_table d ON d.id = r.destination_id
  JOIN country_table c ON c.id = d.country_id
 GROUP BY c.country_name, lower(btrim(r.name))
HAVING count(*) > 1
 ORDER BY 1, 2;

-- Change to COMMIT to save. As written, nothing is saved.
ROLLBACK;
