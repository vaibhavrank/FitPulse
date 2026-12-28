-- ============================================================================
-- FitQuest Event-Driven Polyglot Microservices
-- Building floors: numbers of floors that users gave for buildings on the map.
-- Safe to run again. Existing databases need it applied by hand (see README.md).
-- ============================================================================

-- Holds no user IDs on purpose: they would record where people live and work.
CREATE TABLE IF NOT EXISTS ingestion.building_floors (
    -- Middle of the building's outline, in steps of 0.00001 degrees (about 1 metre).
    latitude INTEGER NOT NULL,
    longitude INTEGER NOT NULL,
    floors INTEGER NOT NULL CHECK (floors BETWEEN 1 AND 200),
    PRIMARY KEY (latitude, longitude)
);
