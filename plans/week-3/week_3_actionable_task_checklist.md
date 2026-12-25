# Week 3 Task Checklist

## Phase 1: Service Scaffolding, Maven Build & Configuration
- [x] **T3.1.1:** Initialize Maven project in `services/scoring-springboot/` with `pom.xml` targeting Java 21 and Spring Boot 3.3+ (`spring-boot-starter-web`, `spring-boot-starter-data-jpa`, `spring-boot-starter-validation`, `spring-boot-starter-actuator`, `spring-kafka`, `postgresql`, `spring-boot-starter-test`, `spring-kafka-test`).
- [x] **T3.1.2:** Configure `src/main/resources/application.yml` and `.env.example` for port `8080`, PostgreSQL `scoring` schema (`spring.jpa.properties.hibernate.default_schema=scoring`, `ddl-auto=validate`), Kafka bootstrap servers (`localhost:9092` / `kafka:29092`), consumer group `fitquest-scoring-group`, `auto-offset-reset=earliest`, and Actuator `/actuator/health` probes (`liveness`/`readiness`).
- [x] **T3.1.3:** Add `JacksonConfig` / `KafkaConsumerConfig` using `StringDeserializer` for keys and values, manual/record-level listener configuration, and JSON deserialization compatible with FastAPI's snake_case `ActivityCompletedEvent` (`v1.0.0`) payloads (no `__TypeId__` headers required).

## Phase 2: JPA Entities, Repositories & Schema Alignment
- [x] **T3.2.1:** Implement `ProcessedEvent` entity mapped to `scoring.processed_events` (`event_id`, `event_type`, `schema_version`, `squad_id`, `occurred_at`, `processed_at`).
- [x] **T3.2.2:** Implement `SquadLeaderboard` entity mapped to `scoring.squad_leaderboards` (`squad_id`, `total_xp`, `total_distance_meters`, `total_activities`, `territories_controlled`, `current_streak_days`, `last_activity_date`, `updated_at`).
- [x] **T3.2.3:** Implement `SquadMemberStats` and `@Embeddable` `SquadMemberStatsId` (`squad_id`, `user_id`) mapped to `scoring.squad_member_stats` (`total_xp`, `total_distance_meters`, `activities_count`, `last_active_at`, `updated_at`).
- [x] **T3.2.4:** Create Spring Data JPA repositories (`ProcessedEventRepository`, `SquadLeaderboardRepository`, `SquadMemberStatsRepository`) including ordered leaderboard query (`ORDER BY total_xp DESC, last_active_at ASC`) for member rankings.

## Phase 3: Kafka Consumer, Event-Time Scoring Engine & Idempotency
- [x] **T3.3.1:** Create `ActivityCompletedEvent` DTO matching `contracts/schemas/activity-completed.v1.schema.json` with Jakarta Bean Validation constraints (`@NotNull`, `@PositiveOrZero`, `@Min(1)`, `schema_version = "1.0.0"`).
- [x] **T3.3.2:** Implement `StreakCalculator` using `occurred_at` converted to UTC `LocalDate` (`first activity -> 1`, `same day -> unchanged`, `next consecutive day -> +1`, `gap > 1 day -> reset to 1`, `late out-of-order past date -> keep current streak and last_activity_date unchanged`).
- [x] **T3.3.3:** Implement `ActivityScoringService.processActivityCompleted(ActivityCompletedEvent)` inside `@Transactional`:
  - Check `processedEventRepository.existsById(event.eventId())` and skip cleanly if already processed.
  - Upsert `SquadLeaderboard` first (to satisfy `fk_member_squad`), accumulating `total_xp`, `total_distance_meters`, `total_activities`, and streak state.
  - Upsert `SquadMemberStats` for `(squad_id, user_id)`, updating `total_xp`, `total_distance_meters`, `activities_count`, and max(`last_active_at`, `occurred_at`).
  - Persist `ProcessedEvent` row at the end of the transaction.
- [x] **T3.3.4:** Implement `ActivityEventConsumer` with `@KafkaListener(topics = "${fitquest.kafka.topics.activities:fitquest.activities}", groupId = "${spring.kafka.consumer.group-id}")`, extracting `trace_id`, `correlation_id`, and `event_id` headers into SLF4J `MDC` (cleaned up in `finally`), deserializing/validating the JSON payload, and delegating to `ActivityScoringService`.

## Phase 4: CQRS Read REST Endpoints, Actuator Health & Docker Integration
- [x] **T3.4.1:** Implement `LeaderboardQueryService` and `LeaderboardController` exposing `GET /api/v1/leaderboards/{squadId}` returning squad totals, rank-ordered `members` list (`1..N`), and `updated_at` (returning `404` or structured error when `squadId` has no recorded stats).
- [x] **T3.4.2:** Implement `ChallengeController` exposing `GET /api/v1/challenges/{squadId}/progress` returning squad challenge metrics (`total_xp`, `total_distance_meters`, `total_activities`, `territories_controlled`, `current_streak_days`, `last_activity_date`, `active_member_count`).
- [x] **T3.4.3:** Create `services/scoring-springboot/Dockerfile` (multi-stage Maven build + Eclipse Temurin 21 JRE runtime) and `.dockerignore`, and add the `scoring-springboot` service on port `8080` to `docker-compose.yml` (depending on healthy `postgres`, `kafka`, and `kafka-init`).

## Phase 5: Testing, End-to-End Verification & Git Checkpoint
- [x] **T3.5.1:** Write JUnit 5 + Mockito unit tests in `StreakCalculatorTest` and `ActivityScoringServiceTest` covering new squad initialization, multi-member aggregation, UTC `occurred_at` streak progression, late offline events, and duplicate `event_id` idempotency.
- [x] **T3.5.2:** Write `ActivityEventConsumerTest` and `@WebMvcTest` controller tests (`LeaderboardControllerTest`, `ChallengeControllerTest`) verifying header/MDC handling, JSON deserialization, and REST response payloads.
- [x] **T3.5.3:** Run `mvn test` inside `services/scoring-springboot/` and confirm all unit/slice tests pass without H2 or embedded Kafka.
- [x] **T3.5.4:** Start the full Docker stack (`docker compose up -d --build`), send a `POST /api/v1/activities/complete` request to `ingestion-fastapi`, verify `scoring.processed_events`, `scoring.squad_leaderboards`, and `scoring.squad_member_stats` in PostgreSQL, query `GET /api/v1/leaderboards/{squadId}` and `GET /api/v1/challenges/{squadId}/progress`, and replay the same Kafka message to confirm zero duplicate mutations.
- [x] **T3.5.5:** Commit Week 3 Spring Boot consumer files and `docker-compose.yml` updates to Git.
