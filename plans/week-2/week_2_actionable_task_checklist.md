# Week 2 Task Checklist (`task.md`)

## Phase 1: Service Scaffolding & Configuration
- [ ] **T2.1.1:** Create the `services/ingestion-fastapi/` folder structure (`app/`, `app/routers/`, `tests/`).
- [ ] **T2.1.2:** Initialize Python dependencies (`fastapi`, `uvicorn[standard]`, `pydantic`, `pydantic-settings`, `sqlalchemy`, `psycopg[binary]` or `asyncpg`, `confluent-kafka`, `pytest`, `httpx`, `ruff`, `mypy`) in `pyproject.toml`.
- [ ] **T2.1.3:** Implement `app/config.py` using `pydantic-settings` to load PostgreSQL (`ingestion` schema), Kafka bootstrap servers (`localhost:9092` or `kafka:29092`), target topic (`fitquest.activities`), and outbox polling settings.

## Phase 2: Database Models & Transactional Outbox Schema
- [ ] **T2.2.1:** Ensure `ingestion.outbox_events` (from Week 1) and a `ingestion.raw_activities` table exist in PostgreSQL `ingestion` schema (add a SQL migration script under `infra/postgres/init/` if `raw_activities` is not yet defined).
- [ ] **T2.2.2:** Define SQLAlchemy ORM models in `app/models.py` for `RawActivity` and `OutboxEvent` (`status`: `PENDING`, `PUBLISHED`, `FAILED`, `created_at`, `published_at`).
- [ ] **T2.2.3:** Configure database session/engine management in `app/db.py` with clean transaction commit/rollback handling.

## Phase 3: Pydantic Contracts, Kafka Producer & Outbox Worker
- [ ] **T2.3.1:** Create Pydantic v2 request and event schemas in `app/schemas.py` matching `contracts/schemas/activity-completed.v1.schema.json` (`event_id`, `schema_version: "1.0.0"`, `occurred_at`, `user_id`, `squad_id`, `activity_type`, `distance_meters`, `duration_seconds`, `xp_earned`).
- [ ] **T2.3.2:** Implement Kafka producer wrapper in `app/producer.py` (`confluent-kafka` or `aiokafka`) that serializes JSON payloads, sets `key = squad_id` (UTF-8 encoded), and attaches headers (`trace_id`, `correlation_id`, `event_id`, `timestamp`).
- [ ] **T2.3.3:** Implement the background Outbox worker in `app/outbox_worker.py` that picks up `PENDING` rows ordered by `created_at`, publishes them to `fitquest.activities`, and marks them `PUBLISHED`.
- [ ] **T2.3.4:** Wire startup/shutdown lifecycle in `app/main.py` (using FastAPI `lifespan`) to start and gracefully stop the Outbox worker and Kafka producer.

## Phase 4: Ingestion & Health Endpoints + Docker Integration
- [ ] **T2.4.1:** Implement `POST /api/v1/activities/complete` in `app/routers/activities.py` to generate/propagate `trace_id` and `correlation_id`, assign `event_id` (UUIDv4), persist `RawActivity` + `OutboxEvent` atomically, and return the response payload.
- [ ] **T2.4.2:** Implement `GET /health` in `app/routers/health.py` to report service and connectivity status.
- [ ] **T2.4.3:** Create `services/ingestion-fastapi/Dockerfile` and add the `ingestion-fastapi` service to `docker-compose.yml` (depending on healthy `postgres` and `kafka`).

## Phase 5: Testing, Verification & Git Checkpoint
- [ ] **T2.5.1:** Write Pytest unit/API tests in `tests/test_activities_api.py` covering valid payloads, Pydantic validation errors, and header/event generation.
- [ ] **T2.5.2:** Write Pytest tests in `tests/test_outbox_and_kafka.py` mocking Kafka broker failures/timeouts to verify outbox rows stay safe in PostgreSQL and publish once recovered.
- [ ] **T2.5.3:** Run `pytest`, `ruff check .`, and `mypy app` inside `services/ingestion-fastapi/`.
- [ ] **T2.5.4:** Send a live `POST /api/v1/activities/complete` request against your running Docker stack and verify the event appears in `fitquest.activities` via Kafka UI (`http://localhost:8090`) with key `squad_id` and observability headers.
- [ ] **T2.5.5:** Commit Week 2 FastAPI producer files to Git.