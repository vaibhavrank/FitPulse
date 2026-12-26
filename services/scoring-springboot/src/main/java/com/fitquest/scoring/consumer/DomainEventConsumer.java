package com.fitquest.scoring.consumer;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fitquest.scoring.dto.DomainEvent;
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

/**
 * Reads, validates and handles one type of event. Invalid events throw {@link
 * IllegalArgumentException}, which sends them to the dead letter topic without a retry.
 */
abstract class DomainEventConsumer<E extends DomainEvent> {

    private static final Logger log = LoggerFactory.getLogger(DomainEventConsumer.class);

    private static final String MDC_TRACE_ID = "trace_id";
    private static final String MDC_CORRELATION_ID = "correlation_id";
    private static final String MDC_EVENT_ID = "event_id";
    private static final String MDC_SQUAD_ID = "squad_id";

    private final ObjectMapper kafkaObjectMapper;
    private final Validator validator;
    private final Class<E> eventType;

    DomainEventConsumer(ObjectMapper kafkaObjectMapper, Validator validator, Class<E> eventType) {
        this.kafkaObjectMapper = kafkaObjectMapper;
        this.validator = validator;
        this.eventType = eventType;
    }

    /** Apply a valid event in one database transaction. */
    abstract void handle(E event);

    final void consumeRecord(ConsumerRecord<String, String> record) {
        putMdcIfPresent(MDC_TRACE_ID, extractHeader(record, MDC_TRACE_ID));
        putMdcIfPresent(MDC_CORRELATION_ID, extractHeader(record, MDC_CORRELATION_ID));
        putMdcIfPresent(MDC_EVENT_ID, extractHeader(record, MDC_EVENT_ID));
        putMdcIfPresent(MDC_SQUAD_ID, record.key());

        try {
            E event = deserializeAndValidate(record.value());
            putMdcIfPresent(MDC_EVENT_ID, event.eventId().toString());
            MDC.remove(MDC_SQUAD_ID);
            if (event.squadId() != null) {
                MDC.put(MDC_SQUAD_ID, event.squadId().toString());
            }

            handleUnlessDatabaseIsDown(event);
        } finally {
            MDC.remove(MDC_TRACE_ID);
            MDC.remove(MDC_CORRELATION_ID);
            MDC.remove(MDC_EVENT_ID);
            MDC.remove(MDC_SQUAD_ID);
        }
    }

    private void handleUnlessDatabaseIsDown(E event) {
        try {
            handle(event);
        } catch (RuntimeException ex) {
            if (DatabaseUnavailableException.isOutage(ex)) {
                log.warn("PostgreSQL is unavailable; scoring is paused until it recovers");
                throw new DatabaseUnavailableException(ex);
            }
            throw ex;
        }
    }

    private E deserializeAndValidate(String payload) {
        if (payload == null || payload.isBlank()) {
            throw new IllegalArgumentException("Kafka message payload must not be null or blank");
        }

        final E event;
        try {
            event = kafkaObjectMapper.readValue(payload, eventType);
        } catch (JsonProcessingException ex) {
            log.error("Failed to deserialize {} payload", eventType.getSimpleName(), ex);
            throw new IllegalArgumentException(
                    "Invalid "
                            + eventType.getSimpleName()
                            + " JSON payload: "
                            + ex.getOriginalMessage(),
                    ex);
        }

        Set<ConstraintViolation<E>> violations = validator.validate(event);
        if (!violations.isEmpty()) {
            String details =
                    violations.stream()
                            .map(v -> v.getPropertyPath() + " " + v.getMessage())
                            .sorted()
                            .collect(Collectors.joining(", "));
            log.error("{} failed contract validation: {}", eventType.getSimpleName(), details);
            throw new IllegalArgumentException(
                    "Invalid " + eventType.getSimpleName() + ": " + details);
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
