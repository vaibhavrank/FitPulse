-- ============================================================================
-- FitQuest Event-Driven Polyglot Microservices
-- Week 1 Initial Database Schema & Table Definitions
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Logical Bounded Context Schemas
CREATE SCHEMA IF NOT EXISTS ingestion;
CREATE SCHEMA IF NOT EXISTS scoring;

-- ============================================================================
-- SCORING BOUNDED CONTEXT (Owned by Java 21 / Spring Boot Consumer)
-- ============================================================================

-- 1. Idempotency Deduplication Store
CREATE TABLE IF NOT EXISTS scoring.processed_events (
    event_id UUID PRIMARY KEY,
    event_type VARCHAR(100) NOT NULL,
    schema_version VARCHAR(20) NOT NULL,
    squad_id UUID NOT NULL,
    occurred_at TIMESTAMPTZ NOT NULL,
    processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_processed_events_squad_occurred
    ON scoring.processed_events (squad_id, occurred_at DESC);

-- 2. Squad-Level Aggregated Leaderboard & Streak State
CREATE TABLE IF NOT EXISTS scoring.squad_leaderboards (
    squad_id UUID PRIMARY KEY,
    total_xp BIGINT NOT NULL DEFAULT 0,
    total_distance_meters DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    total_activities INTEGER NOT NULL DEFAULT 0,
    territories_controlled INTEGER NOT NULL DEFAULT 0,
    current_streak_days INTEGER NOT NULL DEFAULT 0,
    last_activity_date DATE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Individual Member Contributions Within a Squad
CREATE TABLE IF NOT EXISTS scoring.squad_member_stats (
    squad_id UUID NOT NULL,
    user_id UUID NOT NULL,
    total_xp BIGINT NOT NULL DEFAULT 0,
    total_distance_meters DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    activities_count INTEGER NOT NULL DEFAULT 0,
    last_active_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (squad_id, user_id),
    CONSTRAINT fk_member_squad
        FOREIGN KEY (squad_id)
        REFERENCES scoring.squad_leaderboards (squad_id)
        ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_squad_member_stats_ranking
    ON scoring.squad_member_stats (squad_id, total_xp DESC);

-- ============================================================================
-- INGESTION BOUNDED CONTEXT (Owned by Python / FastAPI Producer - Week 2 Prep)
-- ============================================================================

CREATE TABLE IF NOT EXISTS ingestion.outbox_events (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    aggregate_type VARCHAR(100) NOT NULL,
    aggregate_id UUID NOT NULL,
    event_type VARCHAR(100) NOT NULL,
    topic VARCHAR(150) NOT NULL,
    partition_key VARCHAR(100) NOT NULL,
    payload JSONB NOT NULL,
    headers JSONB NOT NULL DEFAULT '{}'::jsonb,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING', -- PENDING, PUBLISHED, FAILED
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    published_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_outbox_pending
    ON ingestion.outbox_events (status, created_at ASC)
    WHERE status = 'PENDING';