# Week 2 Implementation Plan: FastAPI Producer & Transactional Outbox

## 1. Objective
Build the `ingestion-service` in Python 3.11+ / FastAPI inside `services/ingestion-fastapi/` so that `POST /api/v1/activities/complete` validates incoming activity submissions with Pydantic v2, persists raw activity records and outbox events atomically in the PostgreSQL `ingestion` schema, and publishes schema-valid `ActivityCompletedEvent` messages to the `fitquest.activities` Kafka topic with `squad_id` as the partition key and full observability headers.

## 2. Architectural Decisions for Week 2
1. **Transactional Outbox over Direct Dual-Write:** Writing to PostgreSQL and publishing to Kafka in two separate network calls risks losing events or creating inconsistent state if Kafka is temporarily unavailable. Instead, `POST /api/v1/activities/complete` writes the raw activity and an `outbox_events` row (`status = 'PENDING'`) inside a single PostgreSQL transaction in the `ingestion` schema.
2. **Asynchronous Outbox Dispatcher Worker:** A background async worker running within the FastAPI lifespan polls `PENDING` outbox rows, publishes them to `fitquest.activities` using `confluent-kafka` (or `aiokafka`) keyed by `squad_id`, and marks them `PUBLISHED` (with `published_at`) once broker delivery is acknowledged.
3. **Contract-Driven Pydantic v2 Models:** Request and event models enforce the `ActivityCompletedEvent` `v1.0.0` fields (`event_id`, `schema_version`, `occurred_at`, `user_id`, `squad_id`, `activity_type`, `distance_meters`, `duration_seconds`, `xp_earned`) and reject malformed payloads early.
4. **Standardized Observability Headers:** Every published Kafka message attaches `trace_id`, `correlation_id`, `event_id`, and `timestamp` (ISO-8601) in Kafka record headers so downstream Spring Boot consumers and logs can trace events end-to-end.
5. **FastAPI Service Containerization:** Add an `ingestion-fastapi` service definition to `docker-compose.yml` (or a dedicated override/service entry) that waits for PostgreSQL and Kafka healthchecks and reads configuration from `.env`.

## 3. Target Directory Layout (`services/ingestion-fastapi`)
```text
services/ingestion-fastapi/
├── plan.md
├── task.md
├── pyproject.toml
├── Dockerfile
├── .env.example
└── app/
    ├── __init__.py
    ├── main.py
    ├── config.py
    ├── db.py
    ├── models.py
    ├── schemas.py
    ├── producer.py
    ├── outbox_worker.py
    └── routers/
        ├── __init__.py
        ├── health.py
        └── activities.py
└── tests/
    ├── __init__.py
    ├── conftest.py
    ├── test_activities_api.py
    └── test_outbox_and_kafka.py
```

## 4. Week 2 Exit Criteria (Definition of Done)
- [ ] Virtual environment and dependencies are installed cleanly in `services/ingestion-fastapi/` using `uv` or `pip`.
- [ ] `ingestion.raw_activities` (or Week 2 migration) and `ingestion.outbox_events` tables are ready in PostgreSQL `ingestion` schema.
- [ ] `POST /api/v1/activities/complete` validates payloads with Pydantic v2, persists the activity and outbox event in one transaction, and returns `202 Accepted` (or `201 Created`) with `event_id` and `trace_id`.
- [ ] Outbox worker publishes events to `fitquest.activities` with `key = squad_id` and headers (`trace_id`, `correlation_id`, `event_id`, `timestamp`), visible in Kafka UI (`http://localhost:8090`).
- [ ] Pytest suite passes, including tests simulating Kafka broker unavailability/failure while verifying PostgreSQL transaction safety and subsequent recovery.