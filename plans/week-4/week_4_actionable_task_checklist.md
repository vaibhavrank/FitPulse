# Week 4 Task Checklist

## Phase 1: Retry/Backoff Configuration & Kafka Producer Setup
- [x] **T4.1.1:** Update `services/scoring-springboot/src/main/resources/application.yml` and `.env.example` with DLT and resilience properties: `fitquest.kafka.topics.activities-dlt` (`fitquest.activities.DLT`), `fitquest.kafka.retry.initial-interval-ms` (`1000`), `fitquest.kafka.retry.multiplier` (`2.0`), `fitquest.kafka.retry.max-retries` (`3`), `fitquest.admin.api-key` (`${ADMIN_API_KEY}`), and safe consumer `max-poll-records` / `max-poll-interval-ms` backpressure settings.
- [x] **T4.1.2:** Implement `KafkaProducerConfig` defining `ProducerFactory<String, String>` (`StringSerializer` for keys/values, `acks=all`, `enable.idempotence=true`) and `KafkaTemplate<String, String>` for DLT publishing and replay.
- [x] **T4.1.3:** Update `docker-compose.yml` (and root `.env.example` if needed) to pass `KAFKA_ACTIVITIES_DLT_TOPIC` and `ADMIN_API_KEY` into `scoring-springboot`.

## Phase 2: DefaultErrorHandler & DeadLetterPublishingRecoverer
- [x] **T4.2.1:** Configure `DeadLetterPublishingRecoverer` in `KafkaConsumerConfig` using `KafkaTemplate<String, String>` and an explicit destination resolver routing to `new TopicPartition(dltTopic, 0)` (since `fitquest.activities` has 3 partitions and `fitquest.activities.DLT` has 1 partition).
- [x] **T4.2.2:** Configure `DefaultErrorHandler` with `ExponentialBackOffWithMaxRetries(3)` (`initialInterval=1000ms`, `multiplier=2.0`), attach `DeadLetterPublishingRecoverer`, and mark `IllegalArgumentException` as non-retryable so poison-pill JSON/schema failures bypass retries and route immediately to `fitquest.activities.DLT`.
- [x] **T4.2.3:** Wire the `CommonErrorHandler` into `kafkaListenerContainerFactory` and add structured retry-attempt logging (`event_id`, `topic`, `partition`, `offset`, `attempt`, exception class) preserving MDC context.

## Phase 3: Secured DLT Inspection & Replay Operator API
- [x] **T4.3.1:** Add `AdminProperties` (`@ConfigurationProperties("fitquest.admin")`) and create DTOs (`DltMessageResponse`, `DltReplayRequest`, `DltReplayResponse`) with Jakarta Bean Validation on the replay payload.
- [x] **T4.3.2:** Implement `DltReplayService` supporting:
  - Inspecting current records on `fitquest.activities.DLT` (decoding key, payload, `trace_id`, `correlation_id`, `event_id`, and `kafka_dlt-exception-*` headers).
  - Publishing a corrected, contract-valid `ActivityCompletedEvent` back to `fitquest.activities` keyed by `squad_id`, preserving observability headers and tagging `replayed_from_dlt=true` and `replayed_at`.
- [x] **T4.3.3:** Implement `DltAdminController` exposing `POST /api/v1/admin/dlt/replay` and `GET /api/v1/admin/dlt/messages`, protected by a constant-time `X-Admin-Api-Key` header check returning `401 Unauthorized` when missing/invalid (mapped cleanly in `GlobalExceptionHandler`).

## Phase 4: Unit & Slice Testing
- [x] **T4.4.1:** Write `KafkaErrorHandlingConfigTest` verifying exponential backoff configuration (`1000ms`, `2.0x`, `3` retries), non-retryable classification of `IllegalArgumentException`, and `fitquest.activities.DLT` partition-`0` destination resolution for source partitions `0`, `1`, and `2`.
- [x] **T4.4.2:** Write `DltReplayServiceTest` and `DltAdminControllerTest` (`@WebMvcTest`) verifying `401` on missing/invalid API key, `400` on invalid replay payloads, `202`/`200` on valid replay, and preservation of Kafka headers (`squad_id` key, `trace_id`, `correlation_id`, `event_id`, `replayed_from_dlt`).
- [x] **T4.4.3:** Run `mvn -f services/scoring-springboot/pom.xml -o test` and confirm all unit/slice tests pass cleanly without H2 or embedded Kafka.

## Phase 5: Controlled Fault Injection, Live Verification & Git Checkpoint
- [ ] **T4.5.1:** Rebuild and restart the Docker stack (`docker compose up -d --build`) and confirm `fitquest-scoring-springboot` reports `healthy` via `/actuator/health`.
- [ ] **T4.5.2:** **Poison-pill injection:** Produce a malformed JSON payload and a schema-invalid `ActivityCompletedEvent` (`schema_version: "2.0.0"`) to `fitquest.activities`, followed immediately by a valid activity event on the same `squad_id`. Confirm the poison pills land in `fitquest.activities.DLT` with original exception headers and the valid event is scored normally.
- [ ] **T4.5.3:** **Transient PostgreSQL outage injection:** Temporarily pause or disconnect `fitquest-postgres`, publish a valid activity event to `fitquest.activities`, verify retry backoff attempts in `scoring-springboot` logs (`1s`, `2s`, `4s`), and confirm recovery when PostgreSQL is restored (or DLT routing after retry exhaustion).
- [ ] **T4.5.4:** **DLT replay verification:** Inspect DLT entries via `GET /api/v1/admin/dlt/messages` (with `X-Admin-Api-Key`), verify unauthorized calls return `401`, replay a corrected event via `POST /api/v1/admin/dlt/replay`, and confirm it updates `scoring.squad_leaderboards` and `scoring.squad_member_stats` accurately.
- [ ] **T4.5.5:** Commit Week 4 resilience, DLT replay, and Compose updates to Git.
