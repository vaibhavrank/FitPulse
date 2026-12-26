package com.fitquest.scoring.consumer;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fitquest.scoring.dto.ActivityCompletedEvent;
import com.fitquest.scoring.service.ActivityScoringService;
import jakarta.validation.ConstraintViolation;
import jakarta.validation.Validator;
import java.nio.charset.StandardCharsets;
import java.util.Set;
import java.util.stream.Collectors;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.apache.kafka.common.header.Header;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;

/** Kafka listener consuming ActivityCompletedEvent messages keyed by squad_id. */
@Component
public class ActivityEventConsumer {

    private static final Logger log = LoggerFactory.getLogger(ActivityEventConsumer.class);

    private static final String MDC_TRACE_ID = "trace_id";
    private static final String MDC_CORRELATION_ID = "correlation_id";
    private static final String MDC_EVENT_ID = "event_id";
    private static final String MDC_SQUAD_ID = "squad_id";

    private final ObjectMapper kafkaObjectMapper;
    private final Validator validator;
    private final ActivityScoringService scoringService;

    public ActivityEventConsumer(
            @Qualifier("kafkaObjectMapper") ObjectMapper kafkaObjectMapper,
            Validator validator,
            ActivityScoringService scoringService) {
        this.kafkaObjectMapper = kafkaObjectMapper;
        this.validator = validator;
        this.scoringService = scoringService;
    }

    @KafkaListener(
            topics = "${fitquest.kafka.topics.activities:fitquest.activities}",
            groupId = "${spring.kafka.consumer.group-id}")
    public void consume(ConsumerRecord<String, String> record) {
        putMdcIfPresent(MDC_TRACE_ID, extractHeader(record, MDC_TRACE_ID));
        putMdcIfPresent(MDC_CORRELATION_ID, extractHeader(record, MDC_CORRELATION_ID));
        putMdcIfPresent(MDC_EVENT_ID, extractHeader(record, MDC_EVENT_ID));
        putMdcIfPresent(MDC_SQUAD_ID, record.key());

        try {
            ActivityCompletedEvent event = deserializeAndValidate(record.value());
            putMdcIfPresent(MDC_EVENT_ID, event.eventId().toString());
            putMdcIfPresent(MDC_SQUAD_ID, event.squadId().toString());

            score(event);
        } finally {
            MDC.remove(MDC_TRACE_ID);
            MDC.remove(MDC_CORRELATION_ID);
            MDC.remove(MDC_EVENT_ID);
            MDC.remove(MDC_SQUAD_ID);
        }
    }

    private void score(ActivityCompletedEvent event) {
        try {
            scoringService.processActivityCompleted(event);
        } catch (RuntimeException ex) {
            if (DatabaseUnavailableException.isOutage(ex)) {
                log.warn("PostgreSQL is unavailable; scoring is paused until it recovers");
                throw new DatabaseUnavailableException(ex);
            }
            throw ex;
        }
    }

    private ActivityCompletedEvent deserializeAndValidate(String payload) {
        if (payload == null || payload.isBlank()) {
            throw new IllegalArgumentException("Kafka message payload must not be null or blank");
        }

        final ActivityCompletedEvent event;
        try {
            event = kafkaObjectMapper.readValue(payload, ActivityCompletedEvent.class);
        } catch (JsonProcessingException ex) {
            log.error("Failed to deserialize ActivityCompletedEvent payload", ex);
            throw new IllegalArgumentException(
                    "Invalid ActivityCompletedEvent JSON payload: " + ex.getOriginalMessage(), ex);
        }

        Set<ConstraintViolation<ActivityCompletedEvent>> violations = validator.validate(event);
        if (!violations.isEmpty()) {
            String details =
                    violations.stream()
                            .map(v -> v.getPropertyPath() + " " + v.getMessage())
                            .sorted()
                            .collect(Collectors.joining(", "));
            log.error("ActivityCompletedEvent failed contract validation: {}", details);
            throw new IllegalArgumentException("Invalid ActivityCompletedEvent: " + details);
        }

        return event;
    }

    private String extractHeader(ConsumerRecord<String, String> record, String headerName) {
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
