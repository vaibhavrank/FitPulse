-- ============================================================================
-- FitQuest Event-Driven Polyglot Microservices
-- Offline sync: GPS routes of recorded workouts.
-- Safe to run again. Existing databases need it applied by hand (see README.md).
-- ============================================================================

CREATE TABLE IF NOT EXISTS ingestion.activity_routes (
    activity_id UUID PRIMARY KEY
        REFERENCES ingestion.raw_activities (id) ON DELETE CASCADE,
    -- [[longitude, latitude, seconds since the start], ...]
    points JSONB NOT NULL
);
