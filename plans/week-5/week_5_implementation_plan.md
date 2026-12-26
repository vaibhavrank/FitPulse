# Week 5 Implementation Plan: Integration Testing (Testcontainers) & CI Pipeline

## 1. Objective
Verify both services automatically against real PostgreSQL 16 and Apache Kafka 3.7.1 containers, and run every check on each pull request with GitHub Actions.

## 2. Architectural Decisions for Week 5
1. **Production schema in tests:** Containers load `infra/postgres/init/*.sql`, so schema drift between the scripts and the code fails the build.
2. **Unit and integration tests stay separate:** `mvn test` and `pytest` need no Docker. `mvn verify` adds `*IT` classes (Failsafe) and Spotless; `pytest -m integration` runs the container tests.
3. **Database failure injection:** `ScoringPipelineIT` temporarily renames `scoring.processed_events` so scoring transactions fail quickly and predictably. A real connection outage takes about 130 seconds to exhaust retries (30-second connection-pool wait per attempt) and was verified manually in Week 4.
4. **Testcontainers 1.21.4:** Overrides the 1.19.x version managed by Spring Boot 3.3, which cannot talk to current Docker engines.
5. **CI stages:** Python and Java jobs run in parallel; the Docker job then builds both images, starts the Compose stack and checks that a resubmitted activity is scored once.

## 3. Out of Scope
- Pausing the consumer while PostgreSQL is down (events currently go to the DLT after retries).
- Load testing and benchmarks (Week 6).
