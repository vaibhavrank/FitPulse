-- ============================================================================
-- FitQuest Event-Driven Polyglot Microservices
-- Login: accounts, signed-in sessions, squads and squad membership.
-- Safe to run again. Existing databases need it applied by hand (see README.md).
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS ingestion;

CREATE TABLE IF NOT EXISTS ingestion.users (
    id UUID PRIMARY KEY,
    email VARCHAR(254) NOT NULL UNIQUE, -- stored in lower case
    password_hash VARCHAR(255) NOT NULL,
    display_name VARCHAR(50) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- One row per signed-in device. Only hashes of refresh tokens are stored.
CREATE TABLE IF NOT EXISTS ingestion.auth_sessions (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES ingestion.users (id) ON DELETE CASCADE,
    token_hash VARCHAR(64) NOT NULL,
    previous_token_hash VARCHAR(64),
    rotated_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_user
    ON ingestion.auth_sessions (user_id);

CREATE TABLE IF NOT EXISTS ingestion.squads (
    id UUID PRIMARY KEY,
    name VARCHAR(50) NOT NULL,
    invite_code VARCHAR(16) NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ingestion.squad_members (
    user_id UUID NOT NULL REFERENCES ingestion.users (id) ON DELETE CASCADE,
    squad_id UUID NOT NULL REFERENCES ingestion.squads (id) ON DELETE CASCADE,
    joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, squad_id)
);
