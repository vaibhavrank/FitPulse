# FitQuest (FitPulse)

A squad fitness backend. People submit workouts, and squads earn XP, build streaks and compete on leaderboards. A Python service accepts activities, Kafka carries them, and a Java service does the scoring, so slow scoring never holds up a submission.

```mermaid
flowchart LR
    client([Client]) -->|submit activity| api["ingestion-service<br/>Python, FastAPI"]
    api -->|activity + outbox row<br/>in one transaction| pg1[("PostgreSQL<br/>ingestion schema")]
    pg1 -->|outbox worker| kafka[["Kafka<br/>fitquest.activities"]]
    kafka --> scoring["scoring-service<br/>Java, Spring Boot"]
    scoring -->|score + event_id<br/>in one transaction| pg2[("PostgreSQL<br/>scoring schema")]
    scoring -.->|invalid events| dlt[["Dead letter topic"]]
    pg2 -->|leaderboards| client
```

- **Accepted activities are not lost.** The activity and its event are saved together before the API answers. They wait safely if Kafka is down.
- **Activities are not counted twice.** Every event has an `event_id`, and scoring skips any it has already recorded. Clients can send their own ID to make retries safe.
- **Each squad's events stay in order.** `squad_id` is the Kafka partition key.
- **Bad events do not block good ones.** They go to a dead letter topic, where an operator can correct and replay them.
- **Scoring survives a database outage.** It pauses and resumes where it stopped.

More detail: [architecture](docs/architecture.md) and [ADR-001, the reasons behind it](docs/adr/ADR-001-event-driven-polyglot-architecture.md).

## Run It Locally

You need Docker with Compose v2. The first build downloads dependencies and takes a few minutes.

```bash
docker compose up -d --build --wait ingestion-fastapi scoring-springboot
```

Submit an activity, then read the leaderboard a couple of seconds later:

```bash
curl -X POST http://localhost:8000/api/v1/activities/complete \
  -H 'Content-Type: application/json' \
  -d '{"event_id": "550e8400-e29b-41d4-a716-446655440000",
       "user_id": "123e4567-e89b-12d3-a456-426614174001",
       "squad_id": "987fcdeb-51a2-43d7-9012-345678901234",
       "activity_type": "RUN", "distance_meters": 5240.5, "duration_seconds": 1680,
       "xp_earned": 524, "occurred_at": "2026-12-20T10:00:00Z"}'

curl http://localhost:8080/api/v1/leaderboards/987fcdeb-51a2-43d7-9012-345678901234
```

Send the same activity again and the leaderboard does not change.

| Address | What it is |
| :--- | :--- |
| http://localhost:8000/docs | Ingestion API reference |
| http://localhost:8080/actuator/health | Scoring service health |
| http://localhost:8090 | Kafka UI, after `docker compose up -d kafka-ui` |

Defaults work without configuration. To change ports or passwords, copy `.env.example` to `.env`. `docker compose down` stops everything and keeps the data.

## Test It

```bash
# Python: unit tests, then integration tests (Docker needed)
cd services/ingestion-fastapi
pip install -e '.[dev]'
pytest
pytest -m integration

# Java 21: unit tests, or everything including integration tests (Docker needed)
cd services/scoring-springboot
mvn test
mvn verify
```

GitHub Actions runs all of these on every pull request, then builds the images and checks the whole stack end to end.

## Performance

Measured on one 4 vCPU cloud VM that also ran the load generator:

| | Default settings | Faster outbox settings |
| :--- | ---: | ---: |
| API p99 at 200 requests per second | 21 ms | 82 ms |
| Highest rate the API accepted | 233 per second | 224 per second |
| Highest rate published to scoring | 78 per second | 197 per second |

The roadmap's goal of 500–1,000 requests per second is not met yet; the outbox worker is the first limit to remove. No accepted activity was lost or counted twice in any run. See the [full results and how to repeat them](docs/benchmarks.md).

## Project Status

Weeks 1–6 of the [8-week roadmap](plans/README.md) are built. **This is not ready for production use:**

- There is no login. The API trusts the `user_id` and `xp_earned` it is sent.
- Territories exist only as an event contract and Kafka topics.
- The Android app, offline sync and push notifications are planned for Weeks 7 and 8.

## Documentation

| Document | Contents |
| :--- | :--- |
| [docs/architecture.md](docs/architecture.md) | Data flow, partitioning, storage boundaries, failure behaviour |
| [docs/adr/](docs/adr/) | Architecture decision records |
| [docs/benchmarks.md](docs/benchmarks.md) | Load test results and how to repeat them |
| [docs/events.md](docs/events.md) | Event contracts |
| [SPECIFICATION.md](SPECIFICATION.md) | Services, topics and API surface, including planned endpoints |
| [CONSTITUTION.md](CONSTITUTION.md) | Engineering principles |
| [docs/ubuntu_setup.md](docs/ubuntu_setup.md) | Setting up a fresh Ubuntu machine |
| [plans/](plans/README.md) | Roadmap, weekly plans and checklists |
