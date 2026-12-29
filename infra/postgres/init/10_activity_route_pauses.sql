-- ============================================================================
-- FitQuest Event-Driven Polyglot Microservices
-- Pauses in recorded workouts.
-- Safe to run again. Existing databases need it applied by hand (see README.md).
-- ============================================================================

-- [seconds since the start, ...], one for each time the user paused
ALTER TABLE ingestion.activity_routes
    ADD COLUMN IF NOT EXISTS pauses JSONB NOT NULL DEFAULT '[]'::jsonb;
