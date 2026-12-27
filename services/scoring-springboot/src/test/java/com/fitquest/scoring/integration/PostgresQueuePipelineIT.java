package com.fitquest.scoring.integration;

import static org.awaitility.Awaitility.await;

import com.fitquest.scoring.repository.EventQueueRepository;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.apache.kafka.common.header.Headers;
import org.apache.kafka.common.header.internals.RecordHeaders;
import org.junit.jupiter.api.Disabled;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.TestPropertySource;

/** Every scenario of {@link ScoringPipelineIT}, with the PostgreSQL queue in place of Kafka. */
@Import(ScoringPipelineIT.RecordingPush.class)
@TestPropertySource(
        properties = {"fitquest.event-queue=postgres", "fitquest.queue.poll-interval=PT0.1S"})
class PostgresQueuePipelineIT extends ScoringPipelineIT {

    @Autowired private EventQueueRepository queue;

    @Override
    void send(String topic, String key, String eventId, String payload) {
        Headers headers = new RecordHeaders();
        headers.add("event_id", eventId.getBytes(StandardCharsets.UTF_8));
        queue.add(topic, key, payload, headers);
    }

    @Override
    List<ConsumerRecord<String, String>> recordsForSquad(String dlt) {
        return queue.findLatest(dlt, 1000).stream()
                .filter(record -> squadId.equals(record.key()))
                .toList();
    }

    @Override
    void assertNoDeadLettersDuringOutage() {
        // The queue is in the stopped database. The tests check it again after the recovery.
    }

    /** The event cannot even be read again, so count the attempts to read the queue. */
    @Override
    void awaitAttemptBeyondRetryLimit(CapturedOutput output, String eventId) {
        await().atMost(Duration.ofSeconds(60))
                .until(() ->
                        output.getOut()
                                        .lines()
                                        .filter(line ->
                                                line.contains("Could not read the event queue"))
                                        .count()
                                >= 6);
    }

    @Test
    @Override
    @Disabled("Nothing can be added while the database that holds the queue is down")
    void outagePausesScoringAndRecoveryScoresEveryEventOnce(CapturedOutput output) {}
}
