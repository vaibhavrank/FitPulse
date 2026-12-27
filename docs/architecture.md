# FitQuest Architecture

Why the system is built this way is recorded in [ADR-001](./adr/ADR-001-event-driven-polyglot-architecture.md). Event formats are in [events.md](./events.md).

## Data Flow

```mermaid
flowchart TB
    client([Android app])

    subgraph ingestion["ingestion-service (Python, FastAPI) :8000"]
        auth["Sign-in and squads"]
        api["Activities, offline sync,<br/>challenges, devices"]
        worker["Outbox worker"]
    end

    subgraph pg["PostgreSQL 16"]
        subgraph ing_schema["schema: ingestion"]
            accounts[("users, auth_sessions<br/>squads, squad_members<br/>device_tokens")]
            raw[("raw_activities<br/>activity_routes")]
            outbox[("outbox_events")]
        end
        subgraph score_schema["schema: scoring"]
            processed[("processed_events")]
            boards[("squad_leaderboards<br/>squad_member_stats<br/>territories, challenges")]
            alerts[("notifications<br/>member_devices")]
        end
    end

    subgraph kafka["Apache Kafka 3.7 (KRaft)"]
        topic[["fitquest.activities<br/>fitquest.territories<br/>fitquest.challenges<br/>fitquest.members<br/>3 partitions each"]]
        dlt[["One .DLT topic for each<br/>1 partition"]]
    end

    subgraph scoring["scoring-service (Java 21, Spring Boot) :8080"]
        consumer["Kafka consumer"]
        read["GET leaderboards, territories, challenges"]
        admin["Admin DLT inspect and replay"]
        sender["Alert sender"]
    end

    firebase([Firebase])

    client -->|"sign in, join squad"| auth
    auth --> accounts
    client -->|"1. submit activity with token"| api
    api -->|"check membership"| accounts
    api -->|"2. one transaction"| raw
    api -->|"2. one transaction"| outbox
    outbox -->|"3. poll PENDING rows"| worker
    worker -->|"4. publish, then mark PUBLISHED"| topic
    topic -->|"5. consume"| consumer
    consumer -->|"6. one transaction"| processed
    consumer -->|"6. one transaction"| boards
    consumer -->|"6. one transaction"| alerts
    consumer -.->|"malformed, or 3 retries failed"| dlt
    dlt -.-> admin
    admin -.->|"corrected event"| topic
    boards --> read
    read -->|"7. query"| client
    alerts --> sender
    sender --> firebase
    firebase -->|"push notification"| client
```

Tokens are signed by the ingestion service and checked by both services with a shared secret, so neither calls the other. The API answers `202` after step 2. Scores therefore lag behind submissions; [benchmarks.md](./benchmarks.md) shows by how much.

## Partitioning

```mermaid
flowchart LR
    a["Squad A events"] --> hash{{"hash(squad_id)"}}
    b["Squad B events"] --> hash
    c["Squad C events"] --> hash
    hash --> p0["Partition 0"]
    hash --> p1["Partition 1"]
    hash --> p2["Partition 2"]
    p0 --> group["Consumer group<br/>fitquest-scoring-group"]
    p1 --> group
    p2 --> group
```

A squad always maps to the same partition, and each partition is read by one consumer at a time. A squad's leaderboard totals therefore have a single writer. Territory and challenge events come from their own topics and can be handled at the same time as an activity: territories are claimed in one atomic statement, and the challenge consumer locks the squad's leaderboard row. `fitquest.members` is the one topic keyed by `user_id`: each event replaces everything known about a member, and an older one is ignored. The scoring service currently runs one consumer thread for all three partitions; three is the most that could work in parallel without adding partitions.

The outbox worker sends up to 100 events at a time, waits for Kafka to confirm all of them, then marks them published in one commit. Each API process has a worker, and a PostgreSQL advisory lock lets only one publish at a time, which keeps a squad's events in order.

## Storage Boundaries

| Schema | Written and read by | Tables |
| :--- | :--- | :--- |
| `ingestion` | `ingestion-service` only | `users`, `auth_sessions`, `squads`, `squad_members`, `raw_activities`, `activity_routes`, `device_tokens`, `outbox_events` |
| `scoring` | `scoring-service` only | `processed_events`, `squad_leaderboards`, `squad_member_stats`, `territories`, `challenges`, `scored_activities`, `members`, `member_squads`, `member_devices`, `notifications` |

The services share one PostgreSQL instance but never read each other's schema. Kafka is the only link between them. Where there is none, the `queue.events` table takes its place ([hosting.md](./hosting.md)). The shared instance is still a shared point of failure.

## Push Notifications

The scoring service knows when something happens to a squad, but the ingestion service knows who is in it and which phones they use. The ingestion service therefore publishes `member.updated`, and the scoring service keeps a copy.

An alert is saved in the same transaction as the change that caused it. A separate job sends saved alerts through Firebase, so a slow Firebase does not delay scoring. An alert that cannot be sent is tried again for six hours. If the service stops between sending an alert and recording that, the alert can arrive twice.

## What Happens When Something Fails

| Failure | Behaviour |
| :--- | :--- |
| Client loses the response and retries with the same `event_id` | The original `202` is returned; nothing is stored or published again |
| Kafka is down | The API still accepts activities; they wait in `outbox_events` and are sent in order when it returns |
| The outbox worker stops after publishing but before marking the row | The batch is published again and skipped through `processed_events` |
| Malformed or invalid event | Sent straight to the DLT; later events continue |
| Another scoring error | Retried after 1, 2 and 4 seconds, then sent to the DLT |
| PostgreSQL is down | The API returns `500`. The consumer waits at its current offset, retrying at most 10 seconds apart, and resumes when the database returns. Nothing goes to the DLT because of the outage |
| PostgreSQL stops responding during a query | The scoring service gives up on the query after 30 seconds, then waits as above |
