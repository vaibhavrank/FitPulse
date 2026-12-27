package com.fitquest.scoring.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fitquest.scoring.dto.ActivityCompletedEvent;
import com.fitquest.scoring.dto.DltMessageResponse;
import com.fitquest.scoring.dto.DltReplayRequest;
import com.fitquest.scoring.dto.DltReplayResponse;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.apache.kafka.clients.producer.ProducerRecord;
import org.apache.kafka.common.header.Header;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

/** Service for read-only DLT inspection and republishing corrected events. */
@Service
public class DltReplayService {

    private static final Logger log = LoggerFactory.getLogger(DltReplayService.class);

    private static final int MIN_INSPECT_LIMIT = 1;
    private static final int MAX_INSPECT_LIMIT = 200;

    private static final String HEADER_TRACE_ID = "trace_id";
    private static final String HEADER_CORRELATION_ID = "correlation_id";
    private static final String HEADER_EVENT_ID = "event_id";
    private static final String HEADER_EVENT_TYPE = "event_type";
    private static final String HEADER_SCHEMA_VERSION = "schema_version";
    private static final String HEADER_OCCURRED_AT = "occurred_at";
    private static final String HEADER_TIMESTAMP = "timestamp";
    private static final String HEADER_REPLAYED_FROM_DLT = "replayed_from_dlt";
    private static final String HEADER_REPLAYED_AT = "replayed_at";
    private static final String HEADER_DLT_EXCEPTION_FQCN = "kafka_dlt-exception-fqcn";
    private static final String HEADER_DLT_EXCEPTION_MESSAGE = "kafka_dlt-exception-message";

    private final ActivityQueue queue;
    private final ObjectMapper kafkaObjectMapper;
    private final String activitiesTopic;

    public DltReplayService(
            ActivityQueue queue,
            @Qualifier("kafkaObjectMapper") ObjectMapper kafkaObjectMapper,
            @Value("${fitquest.kafka.topics.activities:fitquest.activities}")
                    String activitiesTopic) {
        this.queue = queue;
        this.kafkaObjectMapper = kafkaObjectMapper;
        this.activitiesTopic = activitiesTopic;
    }

    /** Inspect records currently on fitquest.activities.DLT without removing them. */
    public List<DltMessageResponse> inspectDltMessages(int limit) {
        int boundedLimit = Math.max(MIN_INSPECT_LIMIT, Math.min(MAX_INSPECT_LIMIT, limit));
        return queue.readDeadLetters(boundedLimit).stream()
                .map(this::toDltMessageResponse)
                .toList();
    }

    /** Republish a validated, corrected ActivityCompletedEvent back to fitquest.activities. */
    public DltReplayResponse replayEvent(DltReplayRequest request) {
        ActivityCompletedEvent event = request.payload();
        String traceId = resolveOrGenerate(request.traceId());
        String correlationId = resolveOrGenerate(request.correlationId());
        OffsetDateTime replayedAt = OffsetDateTime.now(ZoneOffset.UTC);
        String occurredAtIso = event.occurredAt().withOffsetSameInstant(ZoneOffset.UTC).toString();
        String replayedAtIso = replayedAt.toString();

        String jsonPayload;
        try {
            jsonPayload = kafkaObjectMapper.writeValueAsString(event);
        } catch (JsonProcessingException ex) {
            throw new IllegalArgumentException(
                    "Failed to serialize replay payload: " + ex.getOriginalMessage(), ex);
        }

        String partitionKey = event.squadId().toString();
        ProducerRecord<String, String> record =
                new ProducerRecord<>(activitiesTopic, partitionKey, jsonPayload);
        addHeader(record, HEADER_TRACE_ID, traceId);
        addHeader(record, HEADER_CORRELATION_ID, correlationId);
        addHeader(record, HEADER_EVENT_ID, event.eventId().toString());
        addHeader(record, HEADER_EVENT_TYPE, ActivityCompletedEvent.EVENT_TYPE);
        addHeader(record, HEADER_SCHEMA_VERSION, event.schemaVersion());
        addHeader(record, HEADER_OCCURRED_AT, occurredAtIso);
        addHeader(record, HEADER_TIMESTAMP, replayedAtIso);
        addHeader(record, HEADER_REPLAYED_FROM_DLT, "true");
        addHeader(record, HEADER_REPLAYED_AT, replayedAtIso);

        queue.send(record);

        log.info(
                "Replayed DLT event event_id={} squad_id={} topic={} trace_id={} correlation_id={}",
                event.eventId(),
                partitionKey,
                activitiesTopic,
                traceId,
                correlationId);

        return new DltReplayResponse(
                "replayed",
                activitiesTopic,
                partitionKey,
                event.eventId(),
                traceId,
                correlationId,
                replayedAt);
    }

    private DltMessageResponse toDltMessageResponse(ConsumerRecord<String, String> record) {
        Map<String, String> headers = new LinkedHashMap<>();
        for (Header header : record.headers()) {
            if (header.value() != null) {
                headers.put(header.key(), new String(header.value(), StandardCharsets.UTF_8));
            }
        }
        return new DltMessageResponse(
                record.topic(),
                record.partition(),
                record.offset(),
                Instant.ofEpochMilli(record.timestamp()),
                record.key(),
                record.value(),
                headers.get(HEADER_TRACE_ID),
                headers.get(HEADER_CORRELATION_ID),
                headers.get(HEADER_EVENT_ID),
                headers.get(HEADER_DLT_EXCEPTION_FQCN),
                headers.get(HEADER_DLT_EXCEPTION_MESSAGE),
                headers);
    }

    private void addHeader(ProducerRecord<String, String> record, String key, String value) {
        record.headers().add(key, value.getBytes(StandardCharsets.UTF_8));
    }

    private String resolveOrGenerate(String value) {
        if (value != null && !value.isBlank()) {
            return value.trim();
        }
        return UUID.randomUUID().toString();
    }
}
