-- ============================================================================
-- FitQuest Event-Driven Polyglot Microservices
-- Week 2 Ingestion Schema Migration: Raw Activities Table
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE SCHEMA IF NOT EXISTS ingestion;

CREATE TABLE IF NOT EXISTS ingestion.raw_activities (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    event_id UUID NOT NULL UNIQUE,
    user_id UUID NOT NULL,
    squad_id UUID NOT NULL,
    activity_type VARCHAR(32) NOT NULL,
    distance_meters DOUBLE PRECISION NOT NULL CHECK (distance_meters >= 0),
    duration_seconds INTEGER NOT NULL CHECK (duration_seconds >= 1),
    xp_earned INTEGER NOT NULL CHECK (xp_earned >= 0),
    occurred_at TIMESTAMPTZ NOT NULL,
    trace_id VARCHAR(128) NOT NULL,
    correlation_id VARCHAR(128) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_raw_activities_squad_occurred
    ON ingestion.raw_activities (squad_id, occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_raw_activities_user_occurred
    ON ingestion.raw_activities (user_id, occurred_at DESC);
