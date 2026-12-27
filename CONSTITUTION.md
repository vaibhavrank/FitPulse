# FitQuest Event-Driven Polyglot Microservices — Project Constitution

## 1. Core Architectural Tenets
1. **Strict Polyglot Separation of Concerns:**
   - **Ingestion Plane (Python 3.11+ / FastAPI):** Responsible strictly for low-latency I/O, JWT auth verification, Pydantic v2 payload validation, transactional persistence of raw activities, and publishing domain events to Kafka. Never perform heavy leaderboard aggregations or cross-squad calculations here.
   - **Processing & Query Plane (Java 21 / Spring Boot 3.3+):** Responsible strictly for consuming Kafka events, enforcing idempotency, computing XP/streaks/leaderboards/territory control, triggering FCM alerts, and serving read-optimized CQRS query endpoints.
2. **Event-Driven & Asynchronous by Default:**
   - Inter-service communication occurs **exclusively** via Apache Kafka (KRaft mode). Hosting without Kafka uses the `queue.events` table instead, with the same ordering, retry and dead-letter rules ([hosting](docs/hosting.md)). Synchronous HTTP calls between FastAPI and Spring Boot are strictly prohibited.
3. **At-Least-Once Delivery + Idempotent Consumption:**
   - Producers guarantee at-least-once delivery (via Transactional Outbox / durable writes).
   - Consumers guarantee effective-once state mutations by checking and recording every `event_id` inside a local `@Transactional` boundary (`processed_events` table) before mutating domain state.
4. **Partition-Level Ordering:**
   - All events scoped to a squad (`activity.completed`, `territory.claimed`) **must** use `squad_id` as the Kafka partition key to guarantee strict sequential ordering per squad without global locks.
5. **Event-Time vs. Processing-Time Integrity:**
   - Offline mobile syncs may arrive hours late. All streak calculations, territory takeovers, and push notification triggers must evaluate the event's `occurred_at` (client/domain timestamp), never `processed_at`.
6. **Zero-Mock Integration Parity:**
   - Unit tests mock interfaces; integration tests **must** run against real ephemeral PostgreSQL and Apache Kafka containers via Testcontainers. H2 or embedded in-memory brokers are prohibited.

## 2. Engineering & Code Standards
- **Schema Evolution:** All Kafka payloads are versioned JSON (`schema_version` using SemVer, e.g., `1.0.0`). Breaking changes require a major version bump and a dual-publish/consume migration strategy.
- **Observability First:** Every Kafka message must carry `trace_id`, `correlation_id`, `event_id`, and `occurred_at` in both headers and/or envelope metadata.
- **Resilience:** No poison pill may stall a consumer partition. Failed messages undergo exponential backoff (3 retries: 1s, 2s, 4s) before routing to `<topic>.DLT`. A database outage is not a poison pill: the consumer waits at its current offset and resumes when the database recovers, so valid events never reach the DLT because of it.
- **Single-Command Reproducibility:** Any engineer must be able to clone the repository and spin up the entire backing infrastructure with `docker compose up -d`.