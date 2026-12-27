package com.fitquest.scoring.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.entry;
import static org.awaitility.Awaitility.await;

import com.fasterxml.jackson.databind.JsonNode;
import com.fitquest.scoring.config.TestTokens;
import com.fitquest.scoring.push.PushSender;
import com.fitquest.scoring.service.NotificationService;
import com.github.dockerjava.api.DockerClient;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.TimeUnit;
import org.apache.kafka.clients.admin.Admin;
import org.apache.kafka.clients.admin.NewTopic;
import org.apache.kafka.clients.consumer.Consumer;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.apache.kafka.clients.producer.ProducerRecord;
import org.apache.kafka.common.TopicPartition;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.SpringBootTest.WebEnvironment;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.context.annotation.Bean;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.kafka.core.ConsumerFactory;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.util.TestSocketUtils;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.kafka.KafkaContainer;
import org.testcontainers.utility.MountableFile;

/** Full consumer flow against real Kafka and PostgreSQL using the production init scripts. */
@Testcontainers
@DirtiesContext
@ExtendWith(OutputCaptureExtension.class)
@SpringBootTest(
        webEnvironment = WebEnvironment.RANDOM_PORT,
        properties = {
            "fitquest.kafka.retry.initial-interval-ms=500",
            "fitquest.kafka.retry.outage-max-interval-ms=500",
            "fitquest.admin.api-key=it",
            "fitquest.push.interval=PT0.2S",
            "fitquest.push.territory-wait=2s",
            "fitquest.jwt.secret=" + TestTokens.SECRET,
            // Fail fast so that an outage quickly outlasts the ordinary retry limit.
            "spring.datasource.hikari.connection-timeout=1000",
            "spring.datasource.hikari.data-source-properties.socketTimeout=5"
        })
class ScoringPipelineIT {

    private static final String TOPIC = "fitquest.activities";
    private static final String DLT = "fitquest.activities.DLT";
    private static final String TERRITORIES = "fitquest.territories";
    private static final String TERRITORIES_DLT = "fitquest.territories.DLT";
    private static final String CHALLENGES = "fitquest.challenges";
    private static final String MEMBERS = "fitquest.members";
    private static final Duration TIMEOUT = Duration.ofSeconds(20);

    @Container
    static final PostgreSQLContainer<?> POSTGRES =
            new PostgreSQLContainer<>("postgres:16-alpine")
                    .withDatabaseName("fitquest")
                    .withCopyFileToContainer(
                            MountableFile.forHostPath("../../infra/postgres/init"),
                            "/docker-entrypoint-initdb.d/");

    static {
        // Docker assigns a new random port on every start, so pin one to survive a restart.
        POSTGRES.setPortBindings(List.of(TestSocketUtils.findAvailableTcpPort() + ":5432"));
    }

    @Container static final KafkaContainer KAFKA = new KafkaContainer("apache/kafka:3.7.1");

    @Autowired private KafkaTemplate<String, String> kafkaTemplate;
    @Autowired private ConsumerFactory<String, String> consumerFactory;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private TestRestTemplate rest;
    @Autowired private NotificationService notificationService;

    String squadId;
    private String userId;

    @DynamicPropertySource
    static void containerProperties(DynamicPropertyRegistry registry) throws Exception {
        // Match the partition counts created by kafka-init in docker-compose.yml.
        try (Admin admin = Admin.create(Map.of("bootstrap.servers", KAFKA.getBootstrapServers()))) {
            admin.createTopics(
                            List.of(
                                    new NewTopic(TOPIC, 3, (short) 1),
                                    new NewTopic(DLT, 1, (short) 1),
                                    new NewTopic(TERRITORIES, 3, (short) 1),
                                    new NewTopic(TERRITORIES_DLT, 1, (short) 1),
                                    new NewTopic(CHALLENGES, 3, (short) 1),
                                    new NewTopic(MEMBERS, 3, (short) 1)))
                    .all()
                    .get(30, TimeUnit.SECONDS);
        }
        registry.add("spring.kafka.bootstrap-servers", KAFKA::getBootstrapServers);
        registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        registry.add("spring.datasource.username", POSTGRES::getUsername);
        registry.add("spring.datasource.password", POSTGRES::getPassword);
    }

    @BeforeEach
    void newSquad() {
        squadId = UUID.randomUUID().toString();
        userId = UUID.randomUUID().toString();
        // All tests claim areas in the same place.
        jdbc.update("DELETE FROM scoring.territories");
        // The default HttpURLConnection client throws on a 401 response to a POST.
        rest.getRestTemplate().setRequestFactory(new JdkClientHttpRequestFactory());
    }

    @Test
    void duplicateDeliveriesAreScoredOnce() throws Exception {
        String eventId = UUID.randomUUID().toString();
        String event = event(eventId, 100, "2026-12-20T10:00:00Z", "1.0.0");

        send(eventId, event);
        send(eventId, event);
        // Same key means same partition, so once this is scored both duplicates were handled.
        String last = UUID.randomUUID().toString();
        send(last, event(last, 50, "2026-12-21T10:00:00Z", "1.0.0"));
        awaitProcessed(last);

        JsonNode board = leaderboard();
        assertThat(board.get("total_xp").asLong()).isEqualTo(150);
        assertThat(board.get("total_activities").asInt()).isEqualTo(2);
        assertThat(board.get("current_streak_days").asInt()).isEqualTo(2);
        assertThat(board.get("members")).hasSize(1);
    }

    @Test
    void poisonMessagesGoToDltWithoutBlockingValidEvents() throws Exception {
        String wrongVersion = UUID.randomUUID().toString();
        String valid = UUID.randomUUID().toString();

        send("bad-json", "{not json");
        send(wrongVersion, event(wrongVersion, 7, "2026-12-20T10:00:00Z", "2.0.0"));
        send(valid, event(valid, 50, "2026-12-20T10:00:00Z", "1.0.0"));
        awaitProcessed(valid);

        assertThat(leaderboard().get("total_xp").asLong()).isEqualTo(50);
        List<ConsumerRecord<String, String>> dead = dltRecordsForSquad();
        assertThat(dead).hasSize(2);
        assertThat(dead.get(0).value()).isEqualTo("{not json");
        assertThat(header(dead.get(1), "event_id")).isEqualTo(wrongVersion);
        assertThat(header(dead.get(1), "kafka_dlt-original-topic")).isEqualTo(TOPIC);
        assertThat(header(dead.get(1), "kafka_dlt-exception-message")).contains("schema_version");
    }

    @Test
    void transientDatabaseFailureIsRetriedAndScoredOnce(CapturedOutput output) throws Exception {
        String eventId = UUID.randomUUID().toString();

        breakScoring();
        try {
            send(eventId, event(eventId, 30, "2026-12-20T10:00:00Z", "1.0.0"));
            await().atMost(TIMEOUT)
                    .until(() -> output.getOut().contains("delivery failed: event_id=" + eventId));
        } finally {
            repairScoring();
        }
        awaitProcessed(eventId);

        assertThat(leaderboard().get("total_xp").asLong()).isEqualTo(30);
        assertThat(dltRecordsForSquad()).isEmpty();
    }

    @Test
    void exhaustedRetriesGoToDltAndReplayScoresTheEvent() throws Exception {
        String eventId = UUID.randomUUID().toString();
        String event = event(eventId, 30, "2026-12-20T10:00:00Z", "1.0.0");

        breakScoring();
        try {
            send(eventId, event);
            await().atMost(TIMEOUT).until(() -> dltRecordsForSquad().size() == 1);
        } finally {
            repairScoring();
        }
        assertThat(getLeaderboard().getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);

        assertThat(replay("wrong-key", event)).isEqualTo(HttpStatus.UNAUTHORIZED);
        assertThat(replay("it", event)).isEqualTo(HttpStatus.ACCEPTED);
        awaitProcessed(eventId);
        assertThat(leaderboard().get("total_xp").asLong()).isEqualTo(30);
    }

    @Test
    void outagePausesScoringAndRecoveryScoresEveryEventOnce(CapturedOutput output)
            throws Exception {
        List<String> eventIds = new ArrayList<>();

        stopPostgres();
        try {
            for (int i = 0; i < 5; i++) {
                String eventId = UUID.randomUUID().toString();
                eventIds.add(eventId);
                send(eventId, event(eventId, 10, "2026-12-20T10:00:00Z", "1.0.0"));
            }
            send("bad-json", "{not json");
            awaitAttemptBeyondRetryLimit(output, eventIds.get(0));
            assertThat(dltRecordsForSquad()).isEmpty();
        } finally {
            startPostgres();
        }
        eventIds.forEach(this::awaitProcessed);

        JsonNode board = leaderboard();
        assertThat(board.get("total_xp").asLong()).isEqualTo(50);
        assertThat(board.get("total_activities").asInt()).isEqualTo(5);
        // The poison message queued behind the valid events is still dead-lettered.
        await().atMost(TIMEOUT).until(() -> !dltRecordsForSquad().isEmpty());
        assertThat(dltRecordsForSquad())
                .extracting(ConsumerRecord::value)
                .containsExactly("{not json");
    }

    @ParameterizedTest(name = "frozen={0}")
    @ValueSource(booleans = {false, true})
    void outageDuringScoringTransactionScoresTheEventOnce(boolean frozen, CapturedOutput output)
            throws Exception {
        String first = UUID.randomUUID().toString();
        send(first, event(first, 10, "2026-12-20T10:00:00Z", "1.0.0"));
        awaitProcessed(first);

        String eventId = UUID.randomUUID().toString();
        try (Connection lock = POSTGRES.createConnection("")) {
            // Hold the squad's row so that the scoring transaction is open when the outage starts.
            lock.setAutoCommit(false);
            lock.createStatement()
                    .execute(
                            "SELECT 1 FROM scoring.squad_leaderboards WHERE squad_id = '"
                                    + squadId
                                    + "' FOR UPDATE");
            send(eventId, event(eventId, 20, "2026-12-20T11:00:00Z", "1.0.0"));
            await().atMost(TIMEOUT)
                    .until(() ->
                            jdbc.queryForObject(
                                            "SELECT count(*) FROM pg_stat_activity"
                                                    + " WHERE wait_event_type = 'Lock'",
                                            Integer.class)
                                    == 1);
            if (frozen) {
                docker().pauseContainerCmd(POSTGRES.getContainerId()).exec();
            } else {
                stopPostgres();
            }
            awaitAttemptBeyondRetryLimit(output, eventId);
            assertNoDeadLettersDuringOutage();
        } finally {
            if (frozen) {
                docker().unpauseContainerCmd(POSTGRES.getContainerId()).exec();
            } else {
                startPostgres();
            }
        }
        awaitProcessed(eventId);

        JsonNode board = leaderboard();
        assertThat(board.get("total_xp").asLong()).isEqualTo(30);
        assertThat(board.get("total_activities").asInt()).isEqualTo(2);
        assertThat(dltRecordsForSquad()).isEmpty();
    }

    @Test
    void theLatestClaimControlsATerritoryWhateverOrderEventsArriveIn() throws Exception {
        String rival = UUID.randomUUID().toString();
        String activity = UUID.randomUUID().toString();
        send(activity, event(activity, 10, "2026-12-20T09:00:00Z", "1.0.0"));
        awaitProcessed(activity);

        claim(squadId, "H3_a", "2026-12-20T10:00:00Z");
        claim(squadId, "H3_b", "2026-12-20T10:00:00Z");
        assertThat(controllers()).containsOnly(entry("H3_a", squadId), entry("H3_b", squadId));
        assertThat(leaderboard().get("territories_controlled").asInt()).isEqualTo(2);

        // The rival took one area later, and the other earlier but synced it late.
        claim(rival, "H3_a", "2026-12-20T11:00:00Z");
        claim(rival, "H3_b", "2026-12-20T08:00:00Z");
        assertThat(controllers()).containsOnly(entry("H3_a", rival), entry("H3_b", squadId));
        assertThat(leaderboard().get("territories_controlled").asInt()).isEqualTo(1);
    }

    @Test
    void challengesCountActivitiesByWhenTheyHappenedAndCompleteOnce() throws Exception {
        // Scored before the challenge arrives, but inside its period.
        String early = activity(400, "2026-12-20T10:00:00Z");
        activity(400, "2026-12-19T23:59:59Z");
        activity(400, "2026-12-22T00:00:00Z");
        String challengeId = challenge("XP", 1000);
        assertThat(challenge().get("progress").asDouble()).isEqualTo(400);
        assertThat(challenge().get("completed_at").isNull()).isTrue();

        send(early, event(early, 400, "2026-12-20T10:00:00Z", "1.0.0"));
        activity(300, "2026-12-21T09:00:00Z");
        assertThat(challenge().get("progress").asDouble()).isEqualTo(700);

        activity(300, "2026-12-20T08:00:00Z");
        JsonNode completed = challenge();
        assertThat(completed.get("challenge_id").asText()).isEqualTo(challengeId);
        assertThat(completed.get("progress").asDouble()).isEqualTo(1000);
        // The late activity completed it, but the target was reached by the last one in time.
        assertThat(completed.get("completed_at").asText()).startsWith("2026-12-21T09:00:00");

        activity(50, "2026-12-20T07:00:00Z");
        assertThat(challenge().get("progress").asDouble()).isEqualTo(1050);
        assertThat(challenge().get("completed_at")).isEqualTo(completed.get("completed_at"));
    }

    @ParameterizedTest
    @CsvSource({"DISTANCE, 2000", "ACTIVITIES, 2"})
    void aChallengeForANewSquadCompletesAtItsTarget(String goalType, double target)
            throws Exception {
        challenge(goalType, target);
        assertThat(challenge().get("progress").asDouble()).isZero();
        activity(1, "2026-12-20T10:00:00Z");
        assertThat(challenge().get("completed_at").isNull()).isTrue();
        activity(1, "2026-12-20T11:00:00Z");
        assertThat(challenge().get("progress").asDouble()).isEqualTo(target);
        assertThat(challenge().get("completed_at").asText()).startsWith("2026-12-20T11:00:00");
    }

    /** Score a 1 km activity and wait for it. */
    private String activity(int xp, String occurredAt) throws Exception {
        String eventId = UUID.randomUUID().toString();
        send(eventId, event(eventId, xp, occurredAt, "1.0.0"));
        awaitProcessed(eventId);
        return eventId;
    }

    /** Create a challenge for 20 and 21 December and wait for it. */
    private String challenge(String goalType, double target) throws Exception {
        return challenge(goalType, target, "2026-12-20T00:00:00Z", "2026-12-22T00:00:00Z");
    }

    private String challenge(String goalType, double target, String startsAt, String endsAt)
            throws Exception {
        String eventId = UUID.randomUUID().toString();
        String event =
                """
                {"event_id":"%s","schema_version":"1.0.0","occurred_at":"2026-12-20T00:00:00Z",\
                "user_id":"%s","squad_id":"%s","title":"Weekend","goal_type":"%s","target":%s,\
                "starts_at":"%s","ends_at":"%s"}\
                """
                        .formatted(eventId, userId, squadId, goalType, target, startsAt, endsAt);
        send(CHALLENGES, squadId, eventId, event);
        send(CHALLENGES, squadId, eventId, event);
        awaitProcessed(eventId);
        return eventId;
    }

    /** The squad's only challenge. */
    private JsonNode challenge() {
        JsonNode challenges = get("/api/v1/challenges/" + squadId).getBody();
        assertThat(challenges).hasSize(1);
        return challenges.get(0);
    }

    @Test
    void alertsGoOnceToThePhonesOfTheSquadAndOldNewsIsSkipped() throws Exception {
        String now = Instant.now().toString();
        String lastWeek = Instant.now().minus(Duration.ofDays(7)).toString();
        String phone = "phone-" + squadId;
        member(userId, Instant.now(), squadId, phone);
        // Older news about the member arrives late and must not remove the phone.
        member(userId, Instant.now().minusSeconds(60), squadId, "old-" + phone);

        for (int i = 0; i < 3; i++) {
            claim(squadId, "H3_" + i + squadId, lastWeek);
            claim(UUID.randomUUID().toString(), "H3_" + i + squadId, now);
        }
        claim(squadId, "H3_old" + squadId, "2026-12-01T10:00:00Z");
        claim(UUID.randomUUID().toString(), "H3_old" + squadId, "2026-12-02T10:00:00Z");
        // Completed three weeks ago by a workout that only arrives now.
        challenge("ACTIVITIES", 1, "2026-12-01T00:00:00Z", "2026-12-03T00:00:00Z");
        activity(1, "2026-12-02T10:00:00Z");
        challenge("ACTIVITIES", 1, lastWeek, Instant.now().plusSeconds(600).toString());
        activity(1, now);

        await().atMost(TIMEOUT).until(() -> alerts(phone).size() == 2);
        // Time for a repeated or unwanted alert to appear.
        Thread.sleep(3000);
        assertThat(alerts(phone))
                .containsExactlyInAnyOrder(
                        "Dawn Run: Challenge completed: Weekend",
                        "Dawn Run: You lost 3 territories."
                                + " Go around the area again to take it back.");
    }

    @Test
    void squadsAreWarnedOnceAboutAStreakThatEndsToday() throws Exception {
        String phone = "phone-" + squadId;
        member(userId, Instant.now(), squadId, phone);
        LocalDate today = LocalDate.now(ZoneOffset.UTC);
        activity(1, today.minusDays(2) + "T10:00:00Z");
        activity(1, today.minusDays(1) + "T10:00:00Z");

        notificationService.warnAboutStreaks();
        notificationService.warnAboutStreaks();

        await().atMost(TIMEOUT).until(() -> !alerts(phone).isEmpty());
        Thread.sleep(1000);
        assertThat(alerts(phone))
                .containsExactly(
                        "Dawn Run: Record a workout before midnight UTC to keep your"
                                + " 2-day streak.");
    }

    /** Announce a member with one squad and one phone, and wait for it. */
    private void member(String user, Instant occurredAt, String squad, String phone)
            throws Exception {
        String event =
                """
                {"event_id":"%s","schema_version":"1.0.0","occurred_at":"%s","user_id":"%s",\
                "squads":[{"squad_id":"%s","name":"Dawn Run"}],"device_tokens":["%s"]}\
                """
                        .formatted(UUID.randomUUID(), occurredAt, user, squad, phone);
        send(MEMBERS, user, "member", event);
        await().atMost(TIMEOUT)
                .until(() ->
                        jdbc.queryForObject(
                                        "SELECT count(*) FROM scoring.member_devices"
                                                + " WHERE user_id = ?::uuid",
                                        Integer.class,
                                        user)
                                == 1);
    }

    private List<String> alerts(String phone) {
        return SENT.stream().filter(sent -> sent.phone().equals(phone)).map(Sent::text).toList();
    }

    private record Sent(String phone, String text) {}

    private static final List<Sent> SENT = new CopyOnWriteArrayList<>();

    /** Stands in for Firebase. */
    @TestConfiguration
    static class RecordingPush {

        @Bean
        PushSender pushSender() {
            return (title, body, tokens) -> {
                tokens.forEach(token -> SENT.add(new Sent(token, title + ": " + body)));
                return List.of();
            };
        }
    }

    @Test
    void invalidTerritoryClaimsGoToTheirOwnDlt() throws Exception {
        send(TERRITORIES, squadId, "bad-json", "{not json");
        await().atMost(TIMEOUT).until(() -> recordsForSquad(TERRITORIES_DLT).size() == 1);
        assertThat(dltRecordsForSquad()).isEmpty();
    }

    /** Claim a small square in a place of its own for each test squad, and wait for it. */
    private void claim(String squad, String territoryId, String occurredAt) throws Exception {
        String eventId = UUID.randomUUID().toString();
        String event =
                """
                {"event_id":"%s","schema_version":"1.0.0","occurred_at":"%s","user_id":"%s",\
                "squad_id":"%s","territory_id":"%s","polygon_coordinates":\
                [[77.59,12.97],[77.60,12.97],[77.60,12.98],[77.59,12.98],[77.59,12.97]]}\
                """
                        .formatted(eventId, occurredAt, userId, squad, territoryId);
        send(TERRITORIES, squad, eventId, event);
        awaitProcessed(eventId);
    }

    private Map<String, String> controllers() {
        ResponseEntity<JsonNode> response =
                get("/api/v1/territories?west=77.5&south=12.9&east=77.7&north=13.1");
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        Map<String, String> controllers = new HashMap<>();
        for (JsonNode territory : response.getBody()) {
            assertThat(territory.get("boundary")).hasSize(5);
            controllers.put(
                    territory.get("territory_id").asText(), territory.get("squad_id").asText());
        }
        assertThat(get("/api/v1/territories?west=0&south=0&east=1&north=1").getBody()).isEmpty();
        return controllers;
    }

    void assertNoDeadLettersDuringOutage() {
        assertThat(dltRecordsForSquad()).isEmpty();
    }

    private static DockerClient docker() {
        return POSTGRES.getDockerClient();
    }

    private void stopPostgres() {
        docker().stopContainerCmd(POSTGRES.getContainerId()).exec();
    }

    private void startPostgres() {
        docker().startContainerCmd(POSTGRES.getContainerId()).exec();
        await().atMost(TIMEOUT)
                .ignoreExceptions()
                .until(() -> jdbc.queryForList("SELECT 1") != null);
    }

    /** Ordinary failures are dead-lettered on attempt 4, so attempt 6 proves scoring is waiting. */
    void awaitAttemptBeyondRetryLimit(CapturedOutput output, String eventId) {
        await().atMost(Duration.ofSeconds(60))
                .until(() ->
                        output.getOut()
                                .lines()
                                .anyMatch(line ->
                                        line.contains("event_id=" + eventId)
                                                && line.contains(" attempt=6 ")));
    }

    private String event(String eventId, int xp, String occurredAt, String schemaVersion) {
        return """
        {"event_id":"%s","schema_version":"%s","occurred_at":"%s","user_id":"%s","squad_id":"%s",\
        "activity_type":"RUN","distance_meters":1000.0,"duration_seconds":300,"xp_earned":%d}\
        """
                .formatted(eventId, schemaVersion, occurredAt, userId, squadId, xp);
    }

    private void send(String eventId, String payload) throws Exception {
        send(TOPIC, squadId, eventId, payload);
    }

    void send(String topic, String key, String eventId, String payload) throws Exception {
        ProducerRecord<String, String> record = new ProducerRecord<>(topic, key, payload);
        record.headers().add("event_id", eventId.getBytes(StandardCharsets.UTF_8));
        kafkaTemplate.send(record).get(10, TimeUnit.SECONDS);
    }

    private void awaitProcessed(String eventId) {
        await().atMost(TIMEOUT)
                .until(() ->
                        jdbc.queryForObject(
                                        "SELECT count(*) FROM scoring.processed_events"
                                                + " WHERE event_id = ?::uuid",
                                        Integer.class,
                                        eventId)
                                == 1);
    }

    /** Make every scoring transaction fail without depending on connection-pool timeouts. */
    private void breakScoring() {
        jdbc.execute("ALTER TABLE scoring.processed_events RENAME TO processed_events_offline");
    }

    private void repairScoring() {
        jdbc.execute("ALTER TABLE scoring.processed_events_offline RENAME TO processed_events");
    }

    private ResponseEntity<JsonNode> getLeaderboard() {
        return get("/api/v1/leaderboards/" + squadId);
    }

    private ResponseEntity<JsonNode> get(String url) {
        HttpHeaders headers = new HttpHeaders();
        headers.setBearerAuth(TestTokens.valid());
        return rest.exchange(url, HttpMethod.GET, new HttpEntity<>(headers), JsonNode.class);
    }

    private JsonNode leaderboard() {
        ResponseEntity<JsonNode> response = getLeaderboard();
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        return response.getBody();
    }

    private Object replay(String apiKey, String event) {
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        headers.set("X-Admin-Api-Key", apiKey);
        return rest.postForEntity(
                        "/api/v1/admin/dlt/replay",
                        new HttpEntity<>("{\"payload\":" + event + "}", headers),
                        String.class)
                .getStatusCode();
    }

    private List<ConsumerRecord<String, String>> dltRecordsForSquad() {
        return recordsForSquad(DLT);
    }

    List<ConsumerRecord<String, String>> recordsForSquad(String dlt) {
        TopicPartition partition = new TopicPartition(dlt, 0);
        List<ConsumerRecord<String, String>> found = new ArrayList<>();
        try (Consumer<String, String> consumer =
                consumerFactory.createConsumer("it-" + UUID.randomUUID(), "it")) {
            consumer.assign(List.of(partition));
            consumer.seekToBeginning(List.of(partition));
            long end = consumer.endOffsets(List.of(partition)).get(partition);
            while (consumer.position(partition) < end) {
                for (ConsumerRecord<String, String> record :
                        consumer.poll(Duration.ofMillis(200))) {
                    if (squadId.equals(record.key())) {
                        found.add(record);
                    }
                }
            }
        }
        return found;
    }

    private String header(ConsumerRecord<String, String> record, String name) {
        return new String(record.headers().lastHeader(name).value(), StandardCharsets.UTF_8);
    }
}
