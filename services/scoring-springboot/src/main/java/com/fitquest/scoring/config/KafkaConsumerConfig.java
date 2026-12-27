package com.fitquest.scoring.config;

import com.fitquest.scoring.consumer.DatabaseUnavailableException;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import org.apache.kafka.clients.consumer.ConsumerConfig;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.apache.kafka.common.TopicPartition;
import org.apache.kafka.common.header.Header;
import org.apache.kafka.common.serialization.StringDeserializer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.kafka.KafkaProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.kafka.annotation.EnableKafka;
import org.springframework.kafka.config.ConcurrentKafkaListenerContainerFactory;
import org.springframework.kafka.core.ConsumerFactory;
import org.springframework.kafka.core.DefaultKafkaConsumerFactory;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.kafka.listener.CommonErrorHandler;
import org.springframework.kafka.listener.ContainerProperties;
import org.springframework.kafka.listener.DeadLetterPublishingRecoverer;
import org.springframework.kafka.listener.DefaultErrorHandler;
import org.springframework.kafka.listener.RetryListener;
import org.springframework.kafka.support.ExponentialBackOffWithMaxRetries;
import org.springframework.util.backoff.ExponentialBackOff;

/** Kafka consumer configuration expecting raw UTF-8 JSON payloads with DLT error handling. */
@Configuration
@EnableKafka
public class KafkaConsumerConfig {

    private static final Logger log = LoggerFactory.getLogger(KafkaConsumerConfig.class);

    private static final String MDC_TRACE_ID = "trace_id";
    private static final String MDC_CORRELATION_ID = "correlation_id";
    private static final String MDC_EVENT_ID = "event_id";
    private static final String MDC_SQUAD_ID = "squad_id";

    /** Build a String-keyed/String-valued ConsumerFactory from Spring KafkaProperties. */
    @Bean
    public ConsumerFactory<String, String> consumerFactory(KafkaProperties kafkaProperties) {
        Map<String, Object> props = kafkaProperties.buildConsumerProperties(null);
        props.put(ConsumerConfig.KEY_DESERIALIZER_CLASS_CONFIG, StringDeserializer.class);
        props.put(ConsumerConfig.VALUE_DESERIALIZER_CLASS_CONFIG, StringDeserializer.class);
        props.put(ConsumerConfig.ENABLE_AUTO_COMMIT_CONFIG, false);
        return new DefaultKafkaConsumerFactory<>(props);
    }

    /** Route failed records to partition 0 of the single-partition DLT of their own topic. */
    @Bean
    public DeadLetterPublishingRecoverer deadLetterPublishingRecoverer(
            KafkaTemplate<String, String> kafkaTemplate,
            @Value("${fitquest.kafka.topics.activities:fitquest.activities}")
                    String activitiesTopic,
            @Value("${fitquest.kafka.topics.activities-dlt:fitquest.activities.DLT}")
                    String activitiesDlt) {
        DeadLetterPublishingRecoverer recoverer =
                new DeadLetterPublishingRecoverer(
                        kafkaTemplate,
                        (record, ex) ->
                                new TopicPartition(
                                        record.topic().equals(activitiesTopic)
                                                ? activitiesDlt
                                                : record.topic() + ".DLT",
                                        0));
        recoverer.setVerifyPartition(false);
        return recoverer;
    }

    /**
     * Configure exponential backoff retries (1s, 2s, 4s) for transient failures while routing
     * non-retryable contract/JSON errors (IllegalArgumentException) immediately to the DLT.
     *
     * <p>While PostgreSQL is unavailable the same record is retried without limit, so the consumer
     * waits at its current offset instead of dead-lettering valid events. Each wait must stay well
     * below max.poll.interval.ms, because the consumer does not poll during it.
     */
    @Bean
    public DefaultErrorHandler commonErrorHandler(
            DeadLetterPublishingRecoverer recoverer,
            @Value("${fitquest.kafka.retry.initial-interval-ms:1000}") long initialIntervalMs,
            @Value("${fitquest.kafka.retry.multiplier:2.0}") double multiplier,
            @Value("${fitquest.kafka.retry.max-retries:3}") int maxRetries,
            @Value("${fitquest.kafka.retry.outage-max-interval-ms:10000}")
                    long outageMaxIntervalMs) {
        ExponentialBackOffWithMaxRetries backOff = new ExponentialBackOffWithMaxRetries(maxRetries);
        backOff.setInitialInterval(initialIntervalMs);
        backOff.setMultiplier(multiplier);

        DefaultErrorHandler errorHandler = new DefaultErrorHandler(recoverer, backOff);
        errorHandler.addNotRetryableExceptions(IllegalArgumentException.class);
        ExponentialBackOff outageBackOff = new ExponentialBackOff(initialIntervalMs, multiplier);
        outageBackOff.setMaxInterval(outageMaxIntervalMs);
        errorHandler.setBackOffFunction(
                (record, ex) -> ex instanceof DatabaseUnavailableException ? outageBackOff : null);
        errorHandler.setRetryListeners(buildRetryListener());
        return errorHandler;
    }

    /** Configure record-level offset commits and DLT-backed error handling. */
    @Bean
    public ConcurrentKafkaListenerContainerFactory<String, String> kafkaListenerContainerFactory(
            ConsumerFactory<String, String> consumerFactory,
            CommonErrorHandler commonErrorHandler,
            @Value("${fitquest.event-queue:kafka}") String eventQueue) {
        ConcurrentKafkaListenerContainerFactory<String, String> factory =
                new ConcurrentKafkaListenerContainerFactory<>();
        factory.setConsumerFactory(consumerFactory);
        factory.setCommonErrorHandler(commonErrorHandler);
        // Without Kafka, PostgresQueueConsumer passes events to the same consumers.
        factory.setAutoStartup(eventQueue.equals("kafka"));
        factory.getContainerProperties().setAckMode(ContainerProperties.AckMode.RECORD);
        return factory;
    }

    private RetryListener buildRetryListener() {
        return new RetryListener() {
            @Override
            public void failedDelivery(
                    ConsumerRecord<?, ?> record, Exception ex, int deliveryAttempt) {
                logWithMdc(
                        record,
                        () ->
                                log.warn(
                                        "Kafka consumer delivery failed: event_id={} topic={} "
                                                + "partition={} offset={} attempt={} exception={}",
                                        extractHeader(record, MDC_EVENT_ID),
                                        record.topic(),
                                        record.partition(),
                                        record.offset(),
                                        deliveryAttempt,
                                        ex != null ? ex.getClass().getSimpleName() : "unknown"));
            }

            @Override
            public void recovered(ConsumerRecord<?, ?> record, Exception ex) {
                logWithMdc(
                        record,
                        () ->
                                log.error(
                                        "Kafka record routed to DLT: event_id={} topic={} "
                                                + "partition={} offset={} exception={}",
                                        extractHeader(record, MDC_EVENT_ID),
                                        record.topic(),
                                        record.partition(),
                                        record.offset(),
                                        ex != null ? ex.getClass().getSimpleName() : "unknown"));
            }
        };
    }

    private void logWithMdc(ConsumerRecord<?, ?> record, Runnable logAction) {
        Map<String, String> previous = MDC.getCopyOfContextMap();
        putMdcIfPresent(MDC_TRACE_ID, extractHeader(record, MDC_TRACE_ID));
        putMdcIfPresent(MDC_CORRELATION_ID, extractHeader(record, MDC_CORRELATION_ID));
        putMdcIfPresent(MDC_EVENT_ID, extractHeader(record, MDC_EVENT_ID));
        putMdcIfPresent(MDC_SQUAD_ID, record.key() != null ? record.key().toString() : null);
        try {
            logAction.run();
        } finally {
            if (previous != null) {
                MDC.setContextMap(previous);
            } else {
                MDC.clear();
            }
        }
    }

    private String extractHeader(ConsumerRecord<?, ?> record, String headerName) {
        Header header = record.headers().lastHeader(headerName);
        if (header == null || header.value() == null) {
            return null;
        }
        return new String(header.value(), StandardCharsets.UTF_8);
    }

    private void putMdcIfPresent(String key, String value) {
        if (value != null && !value.isBlank()) {
            MDC.put(key, value);
        }
    }
}
