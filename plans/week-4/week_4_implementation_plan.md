# Week 4 Implementation Plan: Fault Tolerance, Dead Letter Topics & Backpressure

## 1. Objective
Fortify the `scoring-service` (`services/scoring-springboot/`) event pipeline against transient infrastructure outages (such as PostgreSQL connectivity drops) and poison-pill payloads (malformed JSON or contract violations) by adding Spring Kafka `DefaultErrorHandler` with exponential backoff (`1000ms`, `2.0x`, `3` retries), `DeadLetterPublishingRecoverer` routing exhausted/non-retryable records to `fitquest.activities.DLT`, a secured operator replay endpoint (`POST /api/v1/admin/dlt/replay`), and controlled fault-injection verification against the Docker Compose stack.

## 2. Architectural Decisions for Week 4
1. **Exponential Backoff + Retry Classification (`DefaultErrorHandler`):**
   - Configure `ExponentialBackOffWithMaxRetries(3)` with `initialInterval = 1000L` and `multiplier = 2.0` (1s → 2s → 4s), matching `CONSTITUTION.md` §2 and the Project 3 Plan PDF.
   - Mark `IllegalArgumentException` (thrown by `ActivityEventConsumer` for blank payloads, malformed JSON, and Jakarta Bean Validation / `schema_version` failures) as **non-retryable** via `addNotRetryableExceptions(IllegalArgumentException.class)` so poison pills route directly to `fitquest.activities.DLT` without stalling the partition for 7 seconds.
   - Transient failures (e.g., `DataAccessException`, `CannotCreateTransactionException`, PostgreSQL downtime) exhaust the 3 exponential retries before routing to `fitquest.activities.DLT`.
2. **Explicit Partition-0 DLT Destination Resolver (`DeadLetterPublishingRecoverer`):**
   - `fitquest.activities` has **3 partitions** (`0, 1, 2`), while `fitquest.activities.DLT` is created with **1 partition** (`0`) in `docker-compose.yml` (`kafka-init`).
   - By default, `DeadLetterPublishingRecoverer` targets the source partition index, which would fail for records arriving on partitions `1` or `2`. Explicitly resolve the destination to `new TopicPartition(dltTopic, 0)` while keeping original exception headers (`kafka_dlt-exception-*`) and observability headers (`trace_id`, `correlation_id`, `event_id`).
3. **Kafka Producer Configuration inside `scoring-springboot`:**
   - Add `ProducerFactory<String, String>` and `KafkaTemplate<String, String>` (`StringSerializer` for keys and values, `acks=all`, `enable.idempotence=true`) inside `KafkaProducerConfig` (or alongside `KafkaConsumerConfig`) to power both `DeadLetterPublishingRecoverer` and operator DLT replay publishing.
4. **Secured Operator Replay Endpoint (`POST /api/v1/admin/dlt/replay`):**
   - Protect `/api/v1/admin/**` with a lightweight, fail-closed API key check (`X-Admin-Api-Key` header matched via constant-time comparison against `${ADMIN_API_KEY}`) returning `401 Unauthorized` when missing or invalid. No full OAuth2/Spring Security stack is needed for Week 4.
   - Support replaying a validated/corrected `ActivityCompletedEvent` payload (keyed by `squad_id`) back to `fitquest.activities` with original observability headers preserved plus `replayed_from_dlt=true` and `replayed_at` headers, and add a read-only helper `GET /api/v1/admin/dlt/messages` to inspect records sitting on `fitquest.activities.DLT` without committing consumer offsets.
5. **Backpressure & Consumer Stability:**
   - Configure sensible consumer polling/concurrency defaults (`max.poll.records`, `max.poll.interval.ms`) and keep `AckMode.RECORD` so offsets advance cleanly after successful processing or DLT recovery without consumer-group rebalance storms during retry backoffs.
6. **Week 4 Scope Boundary:**
   - Controlled fault injection runs against the live Docker Compose stack (`docker network disconnect` / container pause on `fitquest-postgres` + malformed JSON producer tests). Automated Testcontainers (`PostgreSQLContainer` + `KafkaContainer`) and GitHub Actions CI are deferred to **Week 5**.

## 3. Target Files (`services/scoring-springboot` & `docker-compose.yml`)
```text
services/scoring-springboot/
├── src/main/java/com/fitquest/scoring/
│   ├── config/
│   │   ├── KafkaConsumerConfig.java        # Update: attach DefaultErrorHandler + DeadLetterPublishingRecoverer
│   │   ├── KafkaProducerConfig.java        # New: ProducerFactory<String, String> & KafkaTemplate
│   │   └── AdminProperties.java            # New: @ConfigurationProperties for X-Admin-Api-Key
│   ├── controller/
│   │   ├── GlobalExceptionHandler.java     # Update: map Unauthorized / BadRequest errors cleanly
│   │   └── DltAdminController.java         # New: POST /api/v1/admin/dlt/replay & GET /api/v1/admin/dlt/messages
│   ├── dto/
│   │   ├── DltMessageResponse.java         # New: inspected DLT record metadata, headers & exception info
│   │   └── DltReplayRequest.java           # New: corrected payload & optional trace/correlation headers
│   │   └── DltReplayResponse.java          # New: replay confirmation (topic, partition_key, event_id, trace_id)
│   └── service/
│       └── DltReplayService.java           # New: DLT inspection & replay publishing to fitquest.activities
├── src/main/resources/
│   └── application.yml                     # Update: DLT topic, retry backoff & admin API key properties
└── src/test/java/com/fitquest/scoring/
    ├── config/
    │   └── KafkaErrorHandlingConfigTest.java  # New: retry backoff, non-retryable & partition-0 DLT routing
    ├── service/
    │   └── DltReplayServiceTest.java          # New: replay header propagation & validation tests
    └── controller/
        └── DltAdminControllerTest.java        # New: API key auth (401), replay (202/200) & inspection tests
```

## 4. Week 4 Exit Criteria (Definition of Done)
- [ ] `DefaultErrorHandler` retries transient errors 3 times with exponential backoff (`1000ms`, `2.0x` → 1s, 2s, 4s) and routes exhausted records to `fitquest.activities.DLT` (partition `0`) with original exception and observability headers preserved.
- [ ] Malformed JSON and schema-invalid payloads (`IllegalArgumentException`) skip retries and route immediately to `fitquest.activities.DLT`, leaving subsequent valid events on the same partition unaffected.
- [ ] `POST /api/v1/admin/dlt/replay` rejects missing/invalid `X-Admin-Api-Key` with `401 Unauthorized` and republishes validated corrected payloads to `fitquest.activities` keyed by `squad_id`.
- [ ] Controlled fault injection against the live Docker Compose stack verifies both (a) transient PostgreSQL outage recovery/DLT fallback and (b) poison-pill JSON isolation without stalling the consumer partition.
- [ ] `mvn test` passes cleanly inside `services/scoring-springboot/` with zero H2 or embedded broker mocks.
