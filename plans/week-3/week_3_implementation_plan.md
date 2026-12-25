# Week 3 Implementation Plan: Spring Boot Consumer, Idempotent Scoring & CQRS Read APIs

## 1. Objective
Build the `scoring-service` in Java 21 / Spring Boot 3.3+ inside `services/scoring-springboot/` to consume `ActivityCompletedEvent` (`v1.0.0`) messages from `fitquest.activities` (keyed by `squad_id`), enforce effective-once processing via `scoring.processed_events` inside a `@Transactional` boundary, compute squad XP totals, member rankings, and event-time streaks in `scoring.squad_leaderboards` and `scoring.squad_member_stats`, and expose CQRS read endpoints (`GET /api/v1/leaderboards/{squadId}` and `GET /api/v1/challenges/{squadId}/progress`).

## 2. Architectural Decisions for Week 3
1. **Polyglot Python-to-Java JSON Deserialization (No Spring Type Headers):** `services/ingestion-fastapi` produces canonical JSON payloads with `trace_id`, `correlation_id`, `event_id`, `event_type`, `schema_version`, `occurred_at`, and `timestamp` headers, without Spring Kafka's `__TypeId__` Java class header. The Spring Boot consumer will consume messages as raw JSON (`StringDeserializer`) and deserialize explicitly via a configured Jackson `ObjectMapper` (with `JavaTimeModule` and snake_case property mapping) into a validated `ActivityCompletedEvent` record/DTO, validating `schema_version` (`1.0.0`) and required fields before scoring.
2. **Transactional Idempotent Consumer (`processed_events`):** Every consumed event executes inside a single Spring `@Transactional` service boundary:
   - Check `scoring.processed_events` by `event_id` (and guard against duplicate insert races on the `event_id` primary key).
   - If already present, log at `INFO`/`DEBUG` with `event_id` and `trace_id` and skip state mutation without error so Kafka offsets advance cleanly.
   - Otherwise, mutate `scoring.squad_leaderboards` and `scoring.squad_member_stats`, then persist the `ProcessedEvent` row atomically before commit.
3. **Foreign-Key-Safe Upsert Ordering:** Per `infra/postgres/init/01_init_schemas_and_tables.sql`, `scoring.squad_member_stats` defines `fk_member_squad` referencing `scoring.squad_leaderboards(squad_id)`. The scoring service must upsert `SquadLeaderboard` first (initializing a row if the squad has no prior activities) before upserting `SquadMemberStats`.
4. **Event-Time vs. Processing-Time Streak Evaluation:** Per `CONSTITUTION.md`, all streak updates (`current_streak_days`, `last_activity_date`) and `last_active_at` must be derived strictly from `event.occurred_at` converted to UTC `LocalDate`, never `LocalDate.now()` or `processed_at`. Out-of-order/late offline events with an `activityDate` earlier than `last_activity_date` still credit XP/distance/activity counts without regressing `last_activity_date` or clobbering newer streak progress.
5. **Logical Schema Isolation (`scoring` only):** Configure Hibernate with `default_schema=scoring` and `spring.jpa.hibernate.ddl-auto=validate` against the existing tables initialized in `infra/postgres/init/01_init_schemas_and_tables.sql` (no H2 in-memory DBs and no cross-schema queries into `ingestion.*`).
6. **Observability Context Propagation (MDC):** Extract `trace_id`, `correlation_id`, `event_id`, and `squad_id` from Kafka record headers (falling back to event payload fields where appropriate), populate SLF4J `MDC` for structured log correlation during message handling, and clear `MDC` in a `finally` block.
7. **Maven + Java 21 Build & Week 3 Scope Boundary:** Use Maven (`pom.xml` with Java 21, Spring Boot 3.3+, Spring Web, Spring Data JPA, Spring for Apache Kafka, Spring Boot Actuator, PostgreSQL driver, JUnit 5, Mockito) matching `docs/ubuntu_setup.md`. Exponential backoff retries, `DeadLetterPublishingRecoverer` (`.DLT` routing), and `POST /api/v1/admin/dlt/replay` are deferred to **Week 4**; `TerritoryClaimedEvent` / FCM push notifications are deferred to later weeks.

## 3. Target Directory Layout (`services/scoring-springboot`)
```text
services/scoring-springboot/
├── pom.xml
├── Dockerfile
├── .dockerignore
├── .env.example
└── src/
    ├── main/
    │   ├── java/com/fitquest/scoring/
    │   │   ├── ScoringApplication.java
    │   │   ├── config/
    │   │   │   ├── KafkaConsumerConfig.java
    │   │   │   └── JacksonConfig.java
    │   │   ├── consumer/
    │   │   │   └── ActivityEventConsumer.java
    │   │   ├── controller/
    │   │   │   ├── LeaderboardController.java
    │   │   │   └── ChallengeController.java
    │   │   ├── dto/
    │   │   │   ├── ActivityCompletedEvent.java
    │   │   │   ├── SquadLeaderboardResponse.java
    │   │   │   ├── MemberStatResponse.java
    │   │   │   └── SquadChallengeProgressResponse.java
    │   │   ├── entity/
    │   │   │   ├── ProcessedEvent.java
    │   │   │   ├── SquadLeaderboard.java
    │   │   │   ├── SquadMemberStats.java
    │   │   │   └── SquadMemberStatsId.java
    │   │   ├── repository/
    │   │   │   ├── ProcessedEventRepository.java
    │   │   │   ├── SquadLeaderboardRepository.java
    │   │   │   └── SquadMemberStatsRepository.java
    │   │   └── service/
    │   │       ├── ActivityScoringService.java
    │   │       ├── StreakCalculator.java
    │   │       └── LeaderboardQueryService.java
    │   └── resources/
    │       └── application.yml
    └── test/
        └── java/com/fitquest/scoring/
            ├── service/
            │   ├── ActivityScoringServiceTest.java
            │   └── StreakCalculatorTest.java
            ├── consumer/
            │   └── ActivityEventConsumerTest.java
            └── controller/
                ├── LeaderboardControllerTest.java
                └── ChallengeControllerTest.java
```

## 4. Week 3 Exit Criteria (Definition of Done)
- [ ] `services/scoring-springboot/` builds and passes `mvn test` cleanly on Java 21 without H2 or embedded broker mocks.
- [ ] `ActivityEventConsumer` consumes `ActivityCompletedEvent` messages from `fitquest.activities` in consumer group `fitquest-scoring-group` with `squad_id` ordering preserved per partition.
- [ ] Duplicate `event_id` deliveries (or manual Kafka replay of the same message) are detected via `scoring.processed_events` and produce zero duplicate XP, distance, activity count, or streak mutations.
- [ ] `GET /api/v1/leaderboards/{squadId}`, `GET /api/v1/challenges/{squadId}/progress`, and `GET /actuator/health` respond accurately on port `8080`.
- [ ] Sending `POST /api/v1/activities/complete` to `ingestion-fastapi` flows end-to-end through PostgreSQL outbox -> Kafka (`fitquest.activities`) -> `scoring-springboot` -> PostgreSQL `scoring.*` tables and is queryable via the Spring Boot REST endpoints.
