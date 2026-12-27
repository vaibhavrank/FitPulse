# FitQuest (FitPulse)

A squad fitness app and its backend. People submit workouts, and squads earn XP, build streaks and compete on leaderboards. A Python service accepts activities, Kafka carries them, and a Java service does the scoring, so slow scoring never holds up a submission.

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

- **Squads compete for the map.** Going around an area on a GPS workout claims it, until another squad goes around it later.
- **Squads set themselves goals.** A challenge counts distance, XP or workouts by when they happened, even if they sync late.
- **Phones get alerts** when a squad completes a challenge, loses territory or is about to lose its streak.
- **People submit only as themselves.** Activities need a sign-in and membership of the squad, and the server calculates XP.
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

Create an account and a squad (these commands need `jq`):

```bash
TOKEN=$(curl -s http://localhost:8000/api/v1/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"email": "asha@example.com", "password": "correct horse", "display_name": "Asha"}' \
  | jq -r .access_token)

SQUAD=$(curl -s http://localhost:8000/api/v1/squads \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"name": "Dawn Run"}' | jq -r .id)
```

Submit an activity, then read the leaderboard a couple of seconds later:

```bash
curl http://localhost:8000/api/v1/activities/complete \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"event_id": "550e8400-e29b-41d4-a716-446655440000", "squad_id": "'$SQUAD'",
       "activity_type": "RUN", "distance_meters": 5240.5, "duration_seconds": 1680,
       "occurred_at": "2026-12-20T10:00:00Z"}'

curl -H "Authorization: Bearer $TOKEN" http://localhost:8080/api/v1/leaderboards/$SQUAD
```

Send the same activity again and the leaderboard does not change.

Workouts finished offline go to `POST /api/v1/activities/sync`, up to 50 at a time with their GPS routes. The [event contract](docs/events.md#offline-sync) describes the format.

| Address | What it is |
| :--- | :--- |
| http://localhost:8000/docs | Ingestion API reference |
| http://localhost:8080/actuator/health | Scoring service health |
| http://localhost:8090 | Kafka UI, after `docker compose up -d kafka-ui` |

To put it on the internet for free, see [Free public hosting](docs/hosting.md).

To use it from a phone, see the [Android app](mobile/README.md).

To turn on push notifications, see [Set up alerts](mobile/README.md#set-up-alerts).

Defaults work without configuration. To change ports or passwords, copy `.env.example` to `.env`. `docker compose down` stops everything and keeps the data.

The default `JWT_SECRET` is public, so anyone could sign in as anyone. Set your own before other people can reach the services.

**Upgrading an existing database:** PostgreSQL runs the setup scripts only for a new database, and the scoring service does not start if a table is missing. After updating the code, add the missing tables before starting the services. The scripts change nothing that already exists:

```bash
docker compose up -d --wait postgres
docker compose exec postgres sh -c \
  'cat /docker-entrypoint-initdb.d/*.sql | psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
docker compose up -d --build --wait ingestion-fastapi scoring-springboot
```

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

# Android app: type check and unit tests
cd mobile
npm install
npm run typecheck
npm test
```

GitHub Actions runs all of these on every pull request, then builds the images and checks the whole stack end to end.

## Performance

Measured on one 4 vCPU cloud VM that also ran the load generator:

| Requests per second | Accepted per second | API p99 | Usual delay to score |
| ---: | ---: | ---: | ---: |
| 200 | 200 | 11 ms | 0.5 s |
| 500 | 488 | 994 ms | 0.7 s |
| 1,000 | 502 | 1.7 s | 0.8 s |

The limit on this machine is about 490–500 per second, at the edge of the roadmap's goal of 500–1,000. No accepted activity was lost or counted twice in any run. See the [full results and how to repeat them](docs/benchmarks.md).

## Project Status

Weeks 1–6 of the [8-week roadmap](plans/README.md), login, offline sync, the [Android app](mobile/README.md), territories, challenges and push notifications are built. The [plan for the remaining work](plans/remaining_work_plan.md) lists what comes next. **This is not ready for production use:**

- Sign-in attempts are not limited, and there is no email confirmation or password reset.
- Distances are calculated from GPS routes when one is sent, but a client can still invent a believable workout.
- The Android app opens and signs in on a phone, but no real workout has been recorded with it yet. The installable build is signed with a public test key. Push notifications have been tested only against a stand-in for Firebase.

## Documentation

| Document | Contents |
| :--- | :--- |
| [docs/architecture.md](docs/architecture.md) | Data flow, partitioning, storage boundaries, failure behaviour |
| [docs/adr/](docs/adr/) | Architecture decision records |
| [docs/benchmarks.md](docs/benchmarks.md) | Load test results and how to repeat them |
| [docs/events.md](docs/events.md) | Event contracts |
| [docs/hosting.md](docs/hosting.md) | Free public hosting on Render and Supabase |
| [mobile/README.md](mobile/README.md) | Running and testing the Android app |
| [SPECIFICATION.md](SPECIFICATION.md) | Services, topics and API surface, including planned endpoints |
| [CONSTITUTION.md](CONSTITUTION.md) | Engineering principles |
| [docs/ubuntu_setup.md](docs/ubuntu_setup.md) | Setting up a fresh Ubuntu machine |
| [plans/](plans/README.md) | Roadmap, weekly plans and checklists |
