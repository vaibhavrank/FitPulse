-- ============================================================================
-- FitQuest Event-Driven Polyglot Microservices
-- Event queue: carries events between the services where there is no Kafka
-- (EVENT_QUEUE=postgres). Empty and unused otherwise.
-- Safe to run again. Existing databases need it applied by hand (see README.md).
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS queue;

-- The ingestion service adds rows. The scoring service handles them in order of id and
-- deletes each one, or moves it to its topic's dead letters (<topic>.DLT).
CREATE TABLE IF NOT EXISTS queue.events (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    topic VARCHAR(150) NOT NULL,
    event_key VARCHAR(100) NOT NULL,
    payload TEXT NOT NULL,
    headers JSONB NOT NULL,
    published_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_queue_events_topic ON queue.events (topic, id);
