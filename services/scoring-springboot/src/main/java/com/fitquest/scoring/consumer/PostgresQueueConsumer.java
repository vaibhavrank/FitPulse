package com.fitquest.scoring.consumer;

import com.fitquest.scoring.repository.EventQueueRepository;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Map;
import java.util.Optional;
import java.util.function.Consumer;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.apache.kafka.common.header.Header;
import org.apache.kafka.common.header.Headers;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Reads events from the PostgreSQL queue where there is no Kafka, one at a time and in order.
 *
 * <p>An event is handled and removed in one transaction. Failures follow the same rules as in
 * {@code KafkaConsumerConfig}: invalid events become dead letters at once, others after the retry
 * limit, and a database outage is waited out.
 */
@Component
@ConditionalOnProperty(name = "fitquest.event-queue", havingValue = "postgres")
public class PostgresQueueConsumer {

    private static final Logger log = LoggerFactory.getLogger(PostgresQueueConsumer.class);

    private final EventQueueRepository repository;
    private final TransactionTemplate transaction;
    private final Map<String, Consumer<ConsumerRecord<String, String>>> consumers;
    private final String activitiesTopic;
    private final String activitiesDlt;
    private final Duration initialInterval;
    private final double multiplier;
    private final int maxRetries;
    private final Duration outageMaxInterval;

    // Used only by poll(), which never runs twice at the same time.
    private ConsumerRecord<String, String> current;
    private long failedId = -1;
    private int failures;
    private int outageFailures;
    private long nextAttemptNanos = System.nanoTime();

    public PostgresQueueConsumer(
            EventQueueRepository repository,
            TransactionTemplate transaction,
            ActivityEventConsumer activities,
            TerritoryEventConsumer territories,
            ChallengeEventConsumer challenges,
            MemberEventConsumer members,
            @Value("${fitquest.kafka.topics.activities}") String activitiesTopic,
            @Value("${fitquest.kafka.topics.activities-dlt}") String activitiesDlt,
            @Value("${fitquest.kafka.topics.territories}") String territoriesTopic,
            @Value("${fitquest.kafka.topics.challenges}") String challengesTopic,
            @Value("${fitquest.kafka.topics.members}") String membersTopic,
            @Value("${fitquest.kafka.retry.initial-interval-ms}") long initialIntervalMs,
            @Value("${fitquest.kafka.retry.multiplier}") double multiplier,
            @Value("${fitquest.kafka.retry.max-retries}") int maxRetries,
            @Value("${fitquest.kafka.retry.outage-max-interval-ms}") long outageMaxIntervalMs) {
        this.repository = repository;
        this.transaction = transaction;
        this.consumers =
                Map.of(
                        activitiesTopic, activities::consume,
                        territoriesTopic, territories::consume,
                        challengesTopic, challenges::consume,
                        membersTopic, members::consume);
        this.activitiesTopic = activitiesTopic;
        this.activitiesDlt = activitiesDlt;
        this.initialInterval = Duration.ofMillis(initialIntervalMs);
        this.multiplier = multiplier;
        this.maxRetries = maxRetries;
        this.outageMaxInterval = Duration.ofMillis(outageMaxIntervalMs);
    }

    /** Handle waiting events until none is left or one has to be tried again later. */
    @Scheduled(fixedDelayString = "${fitquest.queue.poll-interval:PT1S}")
    void poll() {
        boolean more = System.nanoTime() - nextAttemptNanos >= 0;
        while (more) {
            current = null;
            try {
                more = Boolean.TRUE.equals(transaction.execute(status -> handleNext()));
                outageFailures = 0;
            } catch (RuntimeException ex) {
                more = recover(ex);
            }
        }
    }

    /** Handle and remove the oldest event, and return whether there was one. */
    private boolean handleNext() {
        if (!repository.lockForReading()) {
            return false;
        }
        Optional<ConsumerRecord<String, String>> next = repository.findNext(consumers.keySet());
        if (next.isEmpty()) {
            return false;
        }
        current = next.get();
        consumers.get(current.topic()).accept(current);
        repository.delete(current.offset());
        return true;
    }

    /** Decide what to do about a failure, and return whether to go on with the next event. */
    private boolean recover(RuntimeException ex) {
        if (current == null || DatabaseUnavailableException.isOutage(ex)) {
            outageFailures++;
            failures = 0;
            logFailure(outageFailures, ex);
            waitBeforeRetry(outageFailures, outageMaxInterval);
            return false;
        }
        failures = current.offset() == failedId ? failures + 1 : 1;
        failedId = current.offset();
        logFailure(failures, ex);
        if (!(ex instanceof IllegalArgumentException) && failures <= maxRetries) {
            waitBeforeRetry(failures, Duration.ofDays(1));
            return false;
        }
        try {
            transaction.executeWithoutResult(status -> moveToDeadLetters(current, ex));
        } catch (RuntimeException moveFailure) {
            log.warn("Could not move an event to the dead letters; trying again", moveFailure);
            failures--;
            waitBeforeRetry(1, outageMaxInterval);
            return false;
        }
        failures = 0;
        return true;
    }

    private void moveToDeadLetters(ConsumerRecord<String, String> event, RuntimeException ex) {
        if (!repository.delete(event.offset())) {
            return; // Another instance has dealt with it in the meantime.
        }
        String topic =
                event.topic().equals(activitiesTopic) ? activitiesDlt : event.topic() + ".DLT";
        // The names that Spring Kafka uses, so that operators see the same details.
        Headers headers = event.headers();
        addHeader(headers, "kafka_dlt-original-topic", event.topic());
        addHeader(headers, "kafka_dlt-exception-fqcn", ex.getClass().getName());
        addHeader(headers, "kafka_dlt-exception-message", String.valueOf(ex.getMessage()));
        repository.add(topic, event.key(), event.value(), headers);
        log.error(
                "Event moved to dead letters: event_id={} topic={} id={} exception={}",
                eventId(event),
                event.topic(),
                event.offset(),
                ex.getClass().getSimpleName());
    }

    private void waitBeforeRetry(int attempt, Duration longest) {
        double millis = initialInterval.toMillis() * Math.pow(multiplier, attempt - 1);
        long bounded = (long) Math.min(millis, longest.toMillis());
        nextAttemptNanos = System.nanoTime() + Duration.ofMillis(bounded).toNanos();
    }

    private void logFailure(int attempt, RuntimeException ex) {
        if (current == null) {
            log.warn("Could not read the event queue; trying again soon", ex);
            return;
        }
        log.warn(
                "Queued event delivery failed: event_id={} topic={} id={} attempt={} exception={}",
                eventId(current),
                current.topic(),
                current.offset(),
                attempt,
                ex.getClass().getSimpleName());
    }

    private static void addHeader(Headers headers, String name, String value) {
        headers.remove(name);
        headers.add(name, value.getBytes(StandardCharsets.UTF_8));
    }

    private static String eventId(ConsumerRecord<String, String> event) {
        Header header = event.headers().lastHeader("event_id");
        return header == null ? null : new String(header.value(), StandardCharsets.UTF_8);
    }
}
