# Week 1 Implementation Plan: Domain Modeling, Event Contracts & Dockerized Local Environment

## 1. Objective
Establish the foundational repository layout, configure a clean Ubuntu 26.0.1 development environment from scratch, formalize versioned JSON event contracts (`ActivityCompletedEvent` and `TerritoryClaimedEvent`), and stand up a reproducible Docker Compose stack running PostgreSQL 16 and Apache Kafka 3.7+ in KRaft mode with initialized database schemas.

## 2. Architectural Decisions for Week 1
1. **Monorepo Structure:** Keep `services/ingestion-fastapi`, `services/scoring-springboot`, `contracts/`, `infra/`, and `docs/` inside a single Git repository (`fitquest-event-driven`) so contracts and Docker infrastructure stay synchronized across PRs.
2. **Logical Database Isolation:** Use a single PostgreSQL 16 container with two distinct schemas (`ingestion` and `scoring`) initialized automatically on container startup via `/docker-entrypoint-initdb.d/`. This prevents accidental cross-service table joins while keeping local RAM usage light.
3. **KRaft Kafka without ZooKeeper:** Use the official `apache/kafka:3.7.1` image configured in combined `broker,controller` KRaft mode with dual listeners (`PLAINTEXT://kafka:29092` for Docker containers and `PLAINTEXT_HOST://localhost:9092` for host IDEs/tests).
4. **Contract-First Verification:** Define formal JSON Schema (Draft 2020-12) files alongside human-readable documentation (`docs/events.md`) so both Pydantic v2 (Python) and Jackson (Java) validate against the exact same contract.

## 3. Repository Directory Blueprint
```text
fitquest-event-driven/
├── CONSTITUTION.md
├── SPECIFICATION.md
├── plan.md
├── task.md
├── docker-compose.yml
├── .env.example
├── .gitignore
├── contracts/
│   └── schemas/
│       ├── activity-completed.v1.schema.json
│       └── territory-claimed.v1.schema.json
├── docs/
│   └── events.md
├── infra/
│   └── postgres/
│       └── init/
│           └── 01_init_schemas_and_tables.sql
└── services/
    ├── ingestion-fastapi/       # Placeholder scaffold in Week 1, implemented in Week 2
    └── scoring-springboot/      # Placeholder scaffold in Week 1, implemented in Week 3
```

## 4. Week 1 Exit Criteria (Definition of Done)
- [ ] Ubuntu 26.0.1 workstation has Docker Engine, Docker Compose v2, Python 3.11+, Java 21 (Temurin/OpenJDK), Maven/Gradle, and VS Code / IntelliJ ready.
- [ ] `docker compose up -d` starts `fitquest-postgres`, `fitquest-kafka` (KRaft), and `fitquest-kafka-ui` cleanly with healthy statuses.
- [ ] PostgreSQL `scoring` schema contains `processed_events`, `squad_leaderboards`, and `squad_member_stats` tables verified via `psql`.
- [ ] Kafka topics `fitquest.activities`, `fitquest.activities.DLT`, `fitquest.territories`, and `fitquest.territories.DLT` exist and accept/deliver test messages.
- [ ] `CONSTITUTION.md`, `SPECIFICATION.md`, `docs/events.md`, and JSON schemas are committed to Git.