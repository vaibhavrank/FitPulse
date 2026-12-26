-- ============================================================================
-- FitQuest Event-Driven Polyglot Microservices
-- Territories: which squad controls each map area.
-- Safe to run again. Existing databases need it applied by hand (see README.md).
-- ============================================================================

CREATE TABLE IF NOT EXISTS scoring.territories (
    territory_id VARCHAR(128) PRIMARY KEY,
    squad_id UUID NOT NULL,
    user_id UUID NOT NULL,
    -- When the loop was closed, not when the event arrived. The latest claim wins.
    claimed_at TIMESTAMPTZ NOT NULL,
    -- Closed ring of [longitude, latitude]
    boundary JSONB NOT NULL,
    center_longitude DOUBLE PRECISION NOT NULL,
    center_latitude DOUBLE PRECISION NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_territories_squad ON scoring.territories (squad_id);
CREATE INDEX IF NOT EXISTS idx_territories_center
    ON scoring.territories (center_latitude, center_longitude);
