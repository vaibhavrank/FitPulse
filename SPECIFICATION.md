# FitQuest Polyglot Event-Driven System Specification

## 1. Bounded Contexts & Service Inventory

| Service | Tech Stack | Port | Database Schema / Ownership | Responsibilities |
| :--- | :--- | :--- | :--- | :--- |
| **`ingestion-service`** | Python 3.11+, FastAPI, SQLAlchemy, Confluent Kafka | `8000` | `ingestion` schema (`users`, `auth_sessions`, `squads`, `squad_members`, `raw_activities`, `activity_routes`, `outbox_events`, `device_tokens`) | Mobile REST ingestion, offline batch sync, JWT auth, Outbox event publishing. |
| **`scoring-service`** | Java 21, Spring Boot 3.3+, Spring Data JPA, Spring Kafka | `8080` | `scoring` schema (`processed_events`, `squad_leaderboards`, `squad_member_stats`, `territories`, `challenges`, `scored_activities`, `members`, `member_squads`, `member_devices`, `notifications`) | Event consumption, XP/streak engine, leaderboard CQRS read APIs, DLT replay, FCM notifications. |
| **`kafka`** | Apache Kafka 3.7+ (KRaft Mode, No ZooKeeper) | `9092` (host) / `29092` (internal) | N/A | Event backbone (`fitquest.activities`, `fitquest.territories`, `fitquest.challenges`, `fitquest.members`, `.DLT` topics). |
| **`postgres`** | PostgreSQL 16 | `5432` | Single instance, logically isolated schemas (`ingestion`, `scoring`) | Durable relational persistence. |

## 2. Kafka Topic Topology
- **`fitquest.activities`**
  - Partitions: `3` | Replication Factor: `1` (local)
  - Partition Key: `squad_id` (UUID string)
  - Events carried: `ActivityCompletedEvent`
- **`fitquest.activities.DLT`**
  - Partitions: `1` | Replication Factor: `1`
  - Purpose: Dead Letter Topic for exhausted retries / deserialization failures.
- **`fitquest.territories`**
  - Partitions: `3` | Replication Factor: `1`
  - Partition Key: `squad_id` (UUID string)
  - Events carried: `TerritoryClaimedEvent`
- **`fitquest.territories.DLT`**
  - Partitions: `1` | Replication Factor: `1`
- **`fitquest.challenges`**
  - Partitions: `3` | Replication Factor: `1`
  - Partition Key: `squad_id` (UUID string)
  - Events carried: `ChallengeCreatedEvent`
- **`fitquest.challenges.DLT`**
  - Partitions: `1` | Replication Factor: `1`
- **`fitquest.members`**
  - Partitions: `3` | Replication Factor: `1`
  - Partition Key: `user_id` (UUID string)
  - Events carried: `MemberUpdatedEvent`
- **`fitquest.members.DLT`**
  - Partitions: `1` | Replication Factor: `1`

## 3. Canonical Event Envelope & Headers
Every Kafka message emitted onto the bus must include:
- **Kafka Record Headers:**
  - `event_id`: UUIDv4 string
  - `event_type`: `activity.completed` | `territory.claimed` | `challenge.created` | `member.updated`
  - `schema_version`: `1.0.0`
  - `trace_id`: W3C / UUID trace identifier
  - `occurred_at`: ISO-8601 UTC timestamp
- **Payload Contracts:** Defined strictly in `docs/events.md` and `contracts/schemas/`.

## 4. API Surface Overview
### FastAPI (`ingestion-service` - Port `8000`)
Every endpoint except `/health` and the first four needs an access token (`Authorization: Bearer ...`).

- `POST /api/v1/auth/register` — Create an account and sign in.
- `POST /api/v1/auth/login` — Sign in with email and password.
- `POST /api/v1/auth/refresh` — Exchange a refresh token for new tokens.
- `POST /api/v1/auth/logout` — End a session.
- `GET /api/v1/auth/me` — Profile of the signed-in user.
- `POST /api/v1/squads`, `GET /api/v1/squads` — Create a squad; list your own.
- `POST /api/v1/squads/join` — Join a squad by invite code.
- `GET /api/v1/squads/{squadId}/members` — Names of a squad's members, for its members only.
- `POST /api/v1/squads/{squadId}/challenges` — Start a challenge for a squad the user belongs to.
- `POST /api/v1/activities/complete` — Real-time single activity completion for a squad the user belongs to. The user comes from the token and XP is calculated by the server. Accepts an optional client-generated `event_id` (UUIDv4) as an idempotency key.
- `POST /api/v1/activities/sync` — Up to 50 workouts finished offline, each with a GPS route or a distance. Returns one result per workout.
- `GET /api/v1/activities?limit=` — The user's own latest activities, newest first, at most 100. The app restores its history from this after a new install.
- `GET /api/v1/activities/{eventId}/route` — GPS route of one of the user's own activities, with its pauses, for replaying it.
- `POST /api/v1/devices/register` — Send the signed-in user's alerts to this phone (FCM device token).
- `POST /api/v1/devices/unregister` — Stop sending alerts to this phone.
- `GET /api/v1/buildings/floors?west=&south=&east=&north=` — Numbers of floors that users gave for buildings in part of the map, at most 0.05 degrees wide and high.
- `POST /api/v1/buildings/floors` — Save a building's number of floors for everyone. The latest answer counts, and the server does not store who gave it.
- `GET /health` — Service & Kafka producer liveness probe.

### Spring Boot (`scoring-service` - Port `8080`)
Leaderboards and challenges need the same access token. Admin endpoints use `X-Admin-Api-Key`.

- `GET /api/v1/leaderboards/{squadId}` — Ranked member stats & total squad XP.
- `GET /api/v1/territories?west=&south=&east=&north=` — Up to 2,000 claimed areas in part of the map, with the squad that controls each.
- `GET /api/v1/challenges/{squadId}` — The squad's challenges with target, progress and completion time.
- `GET /api/v1/challenges/{squadId}/progress` — Squad totals and streak.
- `POST /api/v1/admin/dlt/replay` — Operator endpoint to replay remediated DLT records.
- `GET /actuator/health` — Spring Boot liveness/readiness probe.