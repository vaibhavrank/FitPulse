# Week 1 Task Checklist (`task.md`)

## Phase 1: Ubuntu 26.0.1 Workstation & IDE Setup (From Scratch)
- [ ] **T1.1:** Update Ubuntu apt packages and install core CLI tools (`git`, `curl`, `jq`, `build-essential`, `postgresql-client`).
- [ ] **T1.2:** Install Docker Engine & Docker Compose plugin (`docker compose version`), and add current user to `docker` group.
- [ ] **T1.3:** Install Python 3.11/3.12 (`python3-venv`, `python3-pip`) and `uv` (or `pipx`) for fast Python dependency management.
- [ ] **T1.4:** Install Java 21 LTS (`openjdk-21-jdk`) and Maven (`maven`) via `apt` or `SDKMAN!`, and verify `java -version`.
- [ ] **T1.5:** Install IDEs:
  - **VS Code** (for FastAPI, Docker, Markdown, JSON schemas) + extensions (`Python`, `Pylance`, `Docker`, `YAML`, `SQLTools`).
  - **IntelliJ IDEA Community Edition** (for Java 21 / Spring Boot 3.3+ in Week 3).
- [ ] **T1.6:** Initialize Git repository `fitquest-event-driven` and create the monorepo folder structure.

## Phase 2: Domain Modeling & Event Contracts
- [ ] **T2.1:** Document bounded contexts, aggregate boundaries, and partition key rules (`squad_id`) in `docs/events.md`.
- [ ] **T2.2:** Create JSON Schema `contracts/schemas/activity-completed.v1.schema.json` with strict validation rules (`event_id`, `schema_version`, `occurred_at`, `user_id`, `squad_id`, `activity_type`, `distance_meters`, `duration_seconds`, `xp_earned`).
- [ ] **T2.3:** Create JSON Schema `contracts/schemas/territory-claimed.v1.schema.json` (`event_id`, `schema_version`, `occurred_at`, `squad_id`, `user_id`, `territory_id`, `polygon_coordinates`).
- [ ] **T2.4:** Validate sample JSON payloads against both schemas using Python `jsonschema` CLI or script.

## Phase 3: Dockerized Local Infrastructure (PostgreSQL 16 + Kafka KRaft)
- [ ] **T3.1:** Write `infra/postgres/init/01_init_schemas_and_tables.sql` creating `ingestion` and `scoring` schemas, plus `processed_events`, `squad_leaderboards`, and `squad_member_stats` tables with appropriate indexes.
- [ ] **T3.2:** Write `docker-compose.yml` defining:
  - `postgres` (PostgreSQL 16 Alpine with healthcheck and init volume mount)
  - `kafka` (Apache Kafka 3.7.1 in KRaft mode, dual listeners, healthcheck)
  - `kafka-init` (one-shot container creating `fitquest.activities`, `fitquest.activities.DLT`, `fitquest.territories`, `fitquest.territories.DLT` with 3 partitions)
  - `kafka-ui` (Provectus Kafka UI on port `8090` for visual topic/message inspection)
- [ ] **T3.3:** Create `.env.example` and `.env` with local credentials and port mappings.

## Phase 4: Verification & Git Checkpoint
- [ ] **T4.1:** Run `docker compose up -d` and verify all containers report `healthy` / `exited (0)` (for `kafka-init`).
- [ ] **T4.2:** Connect to PostgreSQL and verify `\dt scoring.*` shows all 3 required tables.
- [ ] **T4.3:** Produce and consume a sample `ActivityCompletedEvent` JSON message via Kafka CLI / Kafka UI on `fitquest.activities`.
- [ ] **T4.4:** Commit all Week 1 artifacts (`CONSTITUTION.md`, `SPECIFICATION.md`, `plan.md`, `task.md`, `docs/events.md`, `contracts/`, `infra/`, `docker-compose.yml`) to `main` branch.