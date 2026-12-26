# Week 5 Task Checklist

## Phase 1: Integration Tests
- [x] **T5.1.1:** Add Testcontainers, Failsafe and Spotless to `services/scoring-springboot/pom.xml`.
- [x] **T5.1.2:** Write `ScoringPipelineIT` covering duplicate delivery, poison messages, retry recovery, DLT routing and replay.
- [x] **T5.1.3:** Write `test_postgres_integration.py` covering concurrent retries and outbox publishing on real PostgreSQL.

## Phase 2: GitHub Actions
- [x] **T5.2.1:** Stage 1: `ruff`, `mypy`, unit and integration `pytest`.
- [x] **T5.2.2:** Stage 2: Java compilation, Spotless, unit and Testcontainers tests via `mvn verify`.
- [x] **T5.2.3:** Stage 3: Docker image builds and an end-to-end smoke test of the Compose stack.

## Phase 3: Health Probes
- [x] **T5.3.1:** `/health` (FastAPI) and `/actuator/health` with liveness/readiness groups (Spring Boot), used by the Compose healthchecks.

## Phase 4: Checkpoint
- [ ] **T5.4.1:** Confirm the pipeline passes on a pull request.
