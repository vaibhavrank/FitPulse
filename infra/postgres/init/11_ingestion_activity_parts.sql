-- ============================================================================
-- FitQuest Event-Driven Polyglot Microservices
-- Activities within one workout, such as a walk, then stairs, then a ride.
-- Safe to run again. Existing databases need it applied by hand (see README.md).
-- ============================================================================

CREATE TABLE IF NOT EXISTS ingestion.activity_parts (
    activity_id UUID PRIMARY KEY
        REFERENCES ingestion.raw_activities (id) ON DELETE CASCADE,
    -- [{kind, start, end, distance_meters, climbed_meters, descended_meters}, ...]
    parts JSONB NOT NULL,
    -- [{kind, points: [[seconds since the start, metres], ...]}, ...] for stairs and lifts
    climbs JSONB NOT NULL
);
