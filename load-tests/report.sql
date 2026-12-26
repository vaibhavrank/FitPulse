-- Pipeline metrics for one load test run, computed from the timestamps the services
-- already store, so nothing has to poll the system while it is under load.
WITH events AS (
    SELECT a.squad_id, a.created_at, o.published_at, p.processed_at
    FROM ingestion.raw_activities a
    JOIN ingestion.outbox_events o ON o.aggregate_id = a.id
    LEFT JOIN scoring.processed_events p ON p.event_id = a.event_id
    WHERE a.correlation_id = :'run_id'
),
steps AS (
    SELECT created_at AS at, 1 AS in_outbox, 0 AS in_kafka FROM events
    UNION ALL
    SELECT published_at, -1, 1 FROM events WHERE published_at IS NOT NULL
    UNION ALL
    SELECT processed_at, 0, -1 FROM events WHERE processed_at IS NOT NULL
),
backlog AS (
    SELECT sum(in_outbox) OVER w AS outbox, sum(in_kafka) OVER w AS kafka
    FROM steps
    WINDOW w AS (ORDER BY at)
)
SELECT json_build_object(
    'stored', count(*),
    'published', count(published_at),
    'scored', count(processed_at),
    'leaderboard_activities',
        (SELECT sum(total_activities) FROM scoring.squad_leaderboards
         WHERE squad_id IN (SELECT squad_id FROM events)),
    'published_per_second',
        round((count(published_at)
            / extract(epoch FROM max(published_at) - min(published_at)))::numeric, 1),
    'scored_per_second',
        round((count(processed_at)
            / extract(epoch FROM max(processed_at) - min(processed_at)))::numeric, 1),
    'max_outbox_backlog', (SELECT max(outbox) FROM backlog),
    'max_kafka_lag', (SELECT max(kafka) FROM backlog),
    'end_to_end_p50_s',
        round((percentile_cont(0.5) WITHIN GROUP (
            ORDER BY extract(epoch FROM processed_at - created_at)))::numeric, 2),
    'end_to_end_p99_s',
        round((percentile_cont(0.99) WITHIN GROUP (
            ORDER BY extract(epoch FROM processed_at - created_at)))::numeric, 2)
)
FROM events;
