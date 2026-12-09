-- =============================================================================
-- cleanup-country-data.sql
--
-- Cleans the country list (country_table), which Import Deal filled with rows
-- that are not countries ("Booking", "Canary Islands", "Rome", "United States
-- of America. Room type and occupancy arrangements should be confirmed at
-- booking.", ...).
--
-- Nothing a quote or booking points at is deleted. Quotes and bookings link to
-- a hotel by id; a hotel keeps its id, so they show the corrected country
-- without being touched.
--
-- What it changes, in order:
--   1. Madeira airport: the copy saved under the "Maderia" country is merged
--      into the existing FNC airport under Portugal (all 11 airport links are
--      repointed), and the name is corrected to "Madeira".
--   2. Destinations and airports saved under a non-country are moved to the
--      real country (Balearics -> Spain, Maldive -> Maldives, United States ->
--      USA, England -> United Kingdom, ...). The full list is in _country_move.
--   3. Destinations that now have the same name inside one country are merged
--      into one (the copy with the most resorts is kept). Their resorts and
--      enquiry links are repointed.
--   4. Resorts that now have the same name inside one destination are merged
--      into one (the copy with the most hotels is kept). Their hotels and
--      enquiry links are repointed. Hotels themselves are NOT merged.
--   5. The two junk chains that nothing uses ("Results" and "Terminal") are
--      removed: hotel, resort, destination. Each delete is guarded, so a row
--      that is in use is left in place.
--   6. The emptied non-country rows are deleted from country_table.
--   7. Airports with no country get one (see _airport_country). Three junk
--      airports nobody uses ("from Newcastle", "Transfer time", "Update") are
--      deleted, again only if nothing points at them.
--   8. Vietnam's country code is corrected from "VM" to "VN".
--
-- What it deliberately leaves alone:
--   - the "Booking" and "Confirmation" countries. Their hotels ("The home of
--     Real Package Holidays(tm)", "Nice Port, Nice, France", ...) are on live
--     quotes and need the real hotel chosen first.
--   - the destination "Man" (moves to Finland with Lapland, name unchanged).
--   - Jersey and Puerto Rico (kept as their own entries).
--   - same-named hotels inside one resort.
--   - other duplicate airports (BKK, BOJ, ENF, IST, RVN, VRN, the two Paris CDG
--     rows, "London Gatwick Airport", "LVL" Liverpool, ...). They get a country
--     here but are not merged.
--   - "KKIA" King Khalid International: Saudi Arabia is not in the country list.
--
-- Expected on production (dry run on a copy of the data, 7 Dec 2026):
-- countries 99 -> 64, destinations 457 -> 400, resorts 1046 -> 965,
-- hotels 3692 -> 3690, airports 203 -> 199 (1 left without a country: KKIA).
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

-- ---------------------------------------------------------------------------
-- Lists the script works from
-- ---------------------------------------------------------------------------

-- Non-country row -> the real country its destinations and airports move to.
CREATE TEMP TABLE _country_move (bad text PRIMARY KEY, good text NOT NULL) ON COMMIT DROP;
INSERT INTO _country_move (bad, good) VALUES
  ('Balearics',        'Spain'),
  ('Canary Islands',   'Spain'),
  ('Barcelona',        'Spain'),
  ('Costa Dorada',     'Spain'),
  ('Ibiza',            'Spain'),
  ('Lanzarote',        'Spain'),
  ('Trade',            'Spain'),               -- holds Fuerteventura
  ('Kos',              'Greece'),
  ('Rhodes',           'Greece'),
  ('Search',           'Greece'),              -- holds Zante
  ('Phuket',           'Thailand'),
  ('Patong',           'Thailand'),
  ('Lapland',          'Finland'),
  ('Bourgas Area',     'Bulgaria'),
  ('Disneyland Paris', 'France'),
  ('French',           'France'),              -- holds Chamonix
  ('Dubai',            'United Arab Emirates'),
  ('Gdansk',           'Poland'),
  ('Lembongan Island', 'Indonesia'),
  ('Marrakech Area',   'Morocco'),
  ('Monte Carlo',      'Monaco'),
  ('Punta Cana',       'Dominican Republic'),
  ('Rome',             'Italy'),
  ('Sharm el Sheikh',  'Egypt'),
  ('Times Square',     'USA'),
  ('Maderia',          'Portugal'),
  ('Maldive',          'Maldives'),
  ('United States',    'USA'),
  ('United States of America', 'USA'),
  ('United States of America. Room type and occupancy arrangements should be confirmed at booking.', 'USA'),
  ('England',          'United Kingdom');

-- Rows deleted in step 6 once nothing points at them: everything above, plus
-- the unused non-countries and the two junk rows emptied in step 5.
CREATE TEMP TABLE _country_delete (name text PRIMARY KEY) ON COMMIT DROP;
INSERT INTO _country_delete (name)
SELECT bad FROM _country_move
UNION ALL
VALUES ('Algarve'), ('Budapest'), ('Results'), ('Terminal');

-- Airport with no country -> its country. Matched on the saved airport code.
CREATE TEMP TABLE _airport_country (code text PRIMARY KEY, country text NOT NULL) ON COMMIT DROP;
INSERT INTO _airport_country (code, country) VALUES
  ('BDS', 'Italy'),
  ('BIO', 'Spain'),
  ('CPH', 'Denmark'),
  ('DUBAI - INTERNATIONAL', 'United Arab Emirates'),
  ('EGC', 'France'),
  ('HND', 'Japan'),
  ('KIX', 'Japan'),
  ('LA ROMANA', 'Dominican Republic'),
  ('LJU', 'Slovenia'),
  ('LONDON GATWICK AIRPORT', 'United Kingdom'),
  ('LTN', 'United Kingdom'),
  ('LVL', 'United Kingdom'),
  ('MALDIVES, INDIAN OCEAN', 'Maldives'),
  ('MALÉ', 'Maldives'),
  ('MNL', 'Philippines'),
  ('MXP', 'Italy'),
  ('NRT', 'Japan'),
  ('PARIS CHARLES DE GAULLE', 'France'),
  ('PARIS CHARLES DE GAULLE (CDG)', 'France'),
  ('PSA', 'Italy'),
  ('PUNTA CANA INTERNATIONAL', 'Dominican Republic'),
  ('RIGA INTERNATIONAL', 'Latvia'),
  ('SXB', 'France'),
  ('TRN', 'Italy'),
  ('VERONA AIRPORT', 'Italy'),
  ('WAW', 'Poland');

-- Guard: every target country must exist exactly once, or nothing runs.
DO $$
DECLARE
  problem text;
BEGIN
  SELECT string_agg(t.name || ' (' || t.n || ' rows)', ', ')
    INTO problem
    FROM (
      SELECT w.name, (SELECT count(*) FROM country_table c WHERE c.country_name = w.name) AS n
        FROM (SELECT good AS name FROM _country_move UNION SELECT country FROM _airport_country) w
    ) t
   WHERE t.n <> 1;
  IF problem IS NOT NULL THEN
    RAISE EXCEPTION 'Target country missing or duplicated: %', problem;
  END IF;
END $$;

-- Before.
SELECT 'before' AS stage,
       (SELECT count(*) FROM country_table)                              AS countries,
       (SELECT count(*) FROM destination_table)                          AS destinations,
       (SELECT count(*) FROM resorts_table)                              AS resorts,
       (SELECT count(*) FROM accomodation_list_table)                    AS hotels,
       (SELECT count(*) FROM airport_table)                              AS airports,
       (SELECT count(*) FROM airport_table WHERE country_id IS NULL)     AS airports_without_country;

-- ---------------------------------------------------------------------------
-- 1. Madeira airport: merge the copy under "Maderia" into the one under Portugal
-- ---------------------------------------------------------------------------
CREATE TEMP TABLE _airport_merge ON COMMIT DROP AS
SELECT l.id AS loser_id, k.id AS keeper_id
  FROM airport_table l
  JOIN country_table lc ON lc.id = l.country_id AND lc.country_name = 'Maderia'
  JOIN airport_table k  ON upper(btrim(k.airport_code)) = upper(btrim(l.airport_code)) AND k.id <> l.id
  JOIN country_table kc ON kc.id = k.country_id AND kc.country_name = 'Portugal'
 WHERE upper(btrim(l.airport_code)) = 'FNC';

UPDATE quote_flights           t SET departing_airport_id   = m.keeper_id FROM _airport_merge m WHERE t.departing_airport_id   = m.loser_id;
UPDATE quote_flights           t SET arrival_airport_id     = m.keeper_id FROM _airport_merge m WHERE t.arrival_airport_id     = m.loser_id;
UPDATE booking_flights         t SET departing_airport_id   = m.keeper_id FROM _airport_merge m WHERE t.departing_airport_id   = m.loser_id;
UPDATE booking_flights         t SET arrival_airport_id     = m.keeper_id FROM _airport_merge m WHERE t.arrival_airport_id     = m.loser_id;
UPDATE flights_table           t SET departure_airport_id   = m.keeper_id FROM _airport_merge m WHERE t.departure_airport_id   = m.loser_id;
UPDATE flights_table           t SET destination_airport_id = m.keeper_id FROM _airport_merge m WHERE t.destination_airport_id = m.loser_id;
UPDATE quote_airport_parking   t SET airport_id             = m.keeper_id FROM _airport_merge m WHERE t.airport_id             = m.loser_id;
UPDATE booking_airport_parking t SET airport_id             = m.keeper_id FROM _airport_merge m WHERE t.airport_id             = m.loser_id;
UPDATE quote_lounge_pass       t SET airport_id             = m.keeper_id FROM _airport_merge m WHERE t.airport_id             = m.loser_id;
UPDATE booking_lounge_pass     t SET airport_id             = m.keeper_id FROM _airport_merge m WHERE t.airport_id             = m.loser_id;
UPDATE enquiry_departure_airport t SET airport_id           = m.keeper_id FROM _airport_merge m WHERE t.airport_id             = m.loser_id;

DELETE FROM airport_table a USING _airport_merge m WHERE a.id = m.loser_id;

UPDATE airport_table SET airport_name = 'Madeira'
 WHERE upper(btrim(airport_code)) = 'FNC' AND airport_name = 'Maderia';

-- ---------------------------------------------------------------------------
-- 2. Move destinations and airports from the non-country to the real country
-- ---------------------------------------------------------------------------
UPDATE destination_table d
   SET country_id = g.id
  FROM country_table b
  JOIN _country_move m ON m.bad = b.country_name
  JOIN country_table g ON g.country_name = m.good
 WHERE d.country_id = b.id;

UPDATE airport_table a
   SET country_id = g.id
  FROM country_table b
  JOIN _country_move m ON m.bad = b.country_name
  JOIN country_table g ON g.country_name = m.good
 WHERE a.country_id = b.id;

-- ---------------------------------------------------------------------------
-- 3. Merge destinations with the same name inside one country
--    Kept copy: most resorts, then most enquiry links, then lowest id.
-- ---------------------------------------------------------------------------
CREATE TEMP TABLE _dest_merge ON COMMIT DROP AS
SELECT s.id AS loser_id, s.keeper_id
  FROM (
    SELECT d.id,
           first_value(d.id) OVER (
             PARTITION BY d.country_id, lower(btrim(d.name))
             ORDER BY (SELECT count(*) FROM resorts_table r WHERE r.destination_id = d.id) DESC,
                      (SELECT count(*) FROM enquiry_destination e WHERE e.destination_id = d.id) DESC,
                      d.id
           ) AS keeper_id
      FROM destination_table d
     WHERE d.country_id IS NOT NULL
  ) s
 WHERE s.id <> s.keeper_id;

-- What is being merged (for review).
SELECT c.country_name AS country, k.name AS destination, count(*) AS copies_removed
  FROM _dest_merge m
  JOIN destination_table k ON k.id = m.keeper_id
  JOIN country_table c ON c.id = k.country_id
 GROUP BY 1, 2
 ORDER BY 1, 2;

-- Keep a "type" (e.g. Florida = State) that only a removed copy carried.
UPDATE destination_table k
   SET type = l.type
  FROM _dest_merge m
  JOIN destination_table l ON l.id = m.loser_id
 WHERE k.id = m.keeper_id AND k.type IS NULL AND l.type IS NOT NULL;

UPDATE resorts_table r SET destination_id = m.keeper_id FROM _dest_merge m WHERE r.destination_id = m.loser_id;

UPDATE enquiry_destination e SET destination_id = m.keeper_id FROM _dest_merge m WHERE e.destination_id = m.loser_id;
-- An enquiry that listed two copies of one destination now lists it twice: keep one.
DELETE FROM enquiry_destination a
 USING enquiry_destination b
 WHERE a.enquiry_id = b.enquiry_id
   AND a.destination_id = b.destination_id
   AND a.ctid > b.ctid
   AND a.destination_id IN (SELECT keeper_id FROM _dest_merge);

DELETE FROM destination_table d USING _dest_merge m WHERE d.id = m.loser_id;

-- ---------------------------------------------------------------------------
-- 4. Merge resorts with the same name inside one destination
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
-- 5. Remove the two junk chains nothing uses ("Results", "Terminal")
--    Every delete checks that nothing points at the row.
-- ---------------------------------------------------------------------------
CREATE TEMP TABLE _junk_dest ON COMMIT DROP AS
SELECT d.id
  FROM destination_table d
  JOIN country_table c ON c.id = d.country_id
 WHERE c.country_name IN ('Results', 'Terminal');

DELETE FROM accomodation_list_table a
 USING resorts_table r
 WHERE a.resorts_id = r.id
   AND r.destination_id IN (SELECT id FROM _junk_dest)
   AND NOT EXISTS (SELECT 1 FROM quote_accomodation   x WHERE x.accomodation_id  = a.id)
   AND NOT EXISTS (SELECT 1 FROM booking_accomodation x WHERE x.accomodation_id  = a.id)
   AND NOT EXISTS (SELECT 1 FROM enquiry_accomodation x WHERE x.accomodation_id  = a.id)
   AND NOT EXISTS (SELECT 1 FROM accommodation_images x WHERE x.accommodation_id = a.id);

DELETE FROM resorts_table r
 WHERE r.destination_id IN (SELECT id FROM _junk_dest)
   AND NOT EXISTS (SELECT 1 FROM accomodation_list_table x WHERE x.resorts_id = r.id)
   AND NOT EXISTS (SELECT 1 FROM enquiry_resorts         x WHERE x.resorts_id = r.id);

DELETE FROM destination_table d
 WHERE d.id IN (SELECT id FROM _junk_dest)
   AND NOT EXISTS (SELECT 1 FROM resorts_table       x WHERE x.destination_id = d.id)
   AND NOT EXISTS (SELECT 1 FROM enquiry_destination x WHERE x.destination_id = d.id);

-- ---------------------------------------------------------------------------
-- 6. Delete the emptied non-country rows
-- ---------------------------------------------------------------------------
DELETE FROM country_table c
 WHERE c.country_name IN (SELECT name FROM _country_delete)
   AND NOT EXISTS (SELECT 1 FROM destination_table d WHERE d.country_id = c.id)
   AND NOT EXISTS (SELECT 1 FROM airport_table     a WHERE a.country_id = c.id);

-- ---------------------------------------------------------------------------
-- 7. Airports with no country
-- ---------------------------------------------------------------------------
UPDATE airport_table a
   SET country_id = c.id
  FROM _airport_country m
  JOIN country_table c ON c.country_name = m.country
 WHERE a.country_id IS NULL
   AND upper(btrim(a.airport_code)) = m.code;

DELETE FROM airport_table a
 WHERE a.country_id IS NULL
   AND upper(btrim(a.airport_code)) IN ('FROM NEWCASTLE', 'TRANSFER TIME', 'UPDATE')
   AND NOT EXISTS (SELECT 1 FROM quote_flights   x WHERE x.departing_airport_id = a.id OR x.arrival_airport_id = a.id)
   AND NOT EXISTS (SELECT 1 FROM booking_flights x WHERE x.departing_airport_id = a.id OR x.arrival_airport_id = a.id)
   AND NOT EXISTS (SELECT 1 FROM flights_table   x WHERE x.departure_airport_id = a.id OR x.destination_airport_id = a.id)
   AND NOT EXISTS (SELECT 1 FROM quote_airport_parking     x WHERE x.airport_id = a.id)
   AND NOT EXISTS (SELECT 1 FROM booking_airport_parking   x WHERE x.airport_id = a.id)
   AND NOT EXISTS (SELECT 1 FROM quote_lounge_pass         x WHERE x.airport_id = a.id)
   AND NOT EXISTS (SELECT 1 FROM booking_lounge_pass       x WHERE x.airport_id = a.id)
   AND NOT EXISTS (SELECT 1 FROM enquiry_departure_airport x WHERE x.airport_id = a.id);

-- ---------------------------------------------------------------------------
-- 8. Vietnam's code
-- ---------------------------------------------------------------------------
UPDATE country_table SET country_code = 'VN' WHERE country_name = 'Vietnam' AND country_code = 'VM';

-- ---------------------------------------------------------------------------
-- After
-- ---------------------------------------------------------------------------
SELECT 'after' AS stage,
       (SELECT count(*) FROM country_table)                              AS countries,
       (SELECT count(*) FROM destination_table)                          AS destinations,
       (SELECT count(*) FROM resorts_table)                              AS resorts,
       (SELECT count(*) FROM accomodation_list_table)                    AS hotels,
       (SELECT count(*) FROM airport_table)                              AS airports,
       (SELECT count(*) FROM airport_table WHERE country_id IS NULL)     AS airports_without_country;

-- Rows from the lists that are still there (expected: none).
SELECT c.country_name AS non_country_still_present,
       (SELECT count(*) FROM destination_table d WHERE d.country_id = c.id) AS destinations,
       (SELECT count(*) FROM airport_table a WHERE a.country_id = c.id)     AS airports
  FROM country_table c
 WHERE c.country_name IN (SELECT name FROM _country_delete)
 ORDER BY 1;

-- Same-named destinations left inside one country (expected: none).
SELECT c.country_name AS country, lower(btrim(d.name)) AS destination, count(*) AS copies
  FROM destination_table d
  JOIN country_table c ON c.id = d.country_id
 GROUP BY 1, 2
HAVING count(*) > 1
 ORDER BY 1, 2;

-- Airports that still have no country (expected: KKIA only).
SELECT airport_code, airport_name FROM airport_table WHERE country_id IS NULL ORDER BY 1;

-- The full country list as it will be.
SELECT country_name, country_code FROM country_table ORDER BY 1;

-- Change to COMMIT to save. As written, nothing is saved.
ROLLBACK;
