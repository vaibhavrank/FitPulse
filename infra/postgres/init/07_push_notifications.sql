-- ============================================================================
-- FitQuest Event-Driven Polyglot Microservices
-- Push notifications: phones, who they belong to, and alerts to send.
-- Safe to run again. Existing databases need it applied by hand (see README.md).
-- ============================================================================

CREATE TABLE IF NOT EXISTS ingestion.device_tokens (
    token VARCHAR(1000) PRIMARY KEY, -- Firebase registration token
    user_id UUID NOT NULL REFERENCES ingestion.users (id) ON DELETE CASCADE,
    registered_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_device_tokens_user ON ingestion.device_tokens (user_id);

-- Copies of what the ingestion service last announced about each member.
CREATE TABLE IF NOT EXISTS scoring.members (
    user_id UUID PRIMARY KEY,
    updated_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS scoring.member_squads (
    squad_id UUID NOT NULL,
    user_id UUID NOT NULL REFERENCES scoring.members (user_id) ON DELETE CASCADE,
    squad_name VARCHAR(50) NOT NULL,
    PRIMARY KEY (squad_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_member_squads_user ON scoring.member_squads (user_id);

CREATE TABLE IF NOT EXISTS scoring.member_devices (
    token VARCHAR(1000) PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES scoring.members (user_id) ON DELETE CASCADE,
    updated_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_member_devices_user ON scoring.member_devices (user_id);

-- Alerts are saved with the change that caused them and sent afterwards.
CREATE TABLE IF NOT EXISTS scoring.notifications (
    notification_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    squad_id UUID NOT NULL,
    kind VARCHAR(30) NOT NULL,
    -- What the alert is about: a challenge title, or the day of a streak.
    subject VARCHAR(100) NOT NULL,
    -- Prevents a second alert about the same thing.
    dedup_key VARCHAR(200) NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    sent_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_notifications_unsent
    ON scoring.notifications (created_at) WHERE sent_at IS NULL;
