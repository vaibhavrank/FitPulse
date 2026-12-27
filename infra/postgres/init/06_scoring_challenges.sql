-- ============================================================================
-- FitQuest Event-Driven Polyglot Microservices
-- Challenges: squad goals, and the activities that count towards them.
-- Safe to run again. Existing databases need it applied by hand (see README.md).
-- ============================================================================

-- Kept per activity, because a late one can belong to any challenge period.
CREATE TABLE IF NOT EXISTS scoring.scored_activities (
    event_id UUID PRIMARY KEY,
    squad_id UUID NOT NULL,
    occurred_at TIMESTAMPTZ NOT NULL,
    distance_meters DOUBLE PRECISION NOT NULL,
    xp_earned INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_scored_activities_squad_occurred
    ON scoring.scored_activities (squad_id, occurred_at);

CREATE TABLE IF NOT EXISTS scoring.challenges (
    challenge_id UUID PRIMARY KEY,
    squad_id UUID NOT NULL,
    created_by UUID NOT NULL,
    title VARCHAR(50) NOT NULL,
    goal_type VARCHAR(20) NOT NULL CHECK (goal_type IN ('DISTANCE', 'XP', 'ACTIVITIES')),
    target DOUBLE PRECISION NOT NULL CHECK (target > 0), -- metres for DISTANCE
    starts_at TIMESTAMPTZ NOT NULL,
    ends_at TIMESTAMPTZ NOT NULL CHECK (ends_at > starts_at),
    -- When the activity that reached the target happened. Set once.
    completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_challenges_squad ON scoring.challenges (squad_id, ends_at);
