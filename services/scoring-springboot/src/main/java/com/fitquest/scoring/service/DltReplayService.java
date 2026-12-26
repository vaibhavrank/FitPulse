package com.fitquest.scoring.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fitquest.scoring.dto.ActivityCompletedEvent;
import com.fitquest.scoring.dto.DltMessageResponse;
import com.fitquest.scoring.dto.DltReplayRequest;
import com.fitquest.scoring.dto.DltReplayResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import org.apache.kafka.clients.consumer.Consumer;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.apache.kafka.clients.consumer.ConsumerRecords;
import org.apache.kafka.clients.producer.ProducerRecord;
import org.apache.kafka.common.TopicPartition;
import org.apache.kafka.common.header.Header;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.kafka.core.ConsumerFactory;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.stereotype.Service;

/** Service for read-only DLT inspection and republishing corrected events to Kafka. */
@Service
public class DltReplayService {

    private static final Logger log = LoggerFactory.getLogger(DltReplayService.class);

    private static final int MIN_INSPECT_LIMIT = 1;
    private static final int MAX_INSPECT_LIMIT = 200;
    private static final long SEND_TIMEOUT_SECONDS = 5L;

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

    private final ConsumerFactory<String, String> consumerFactory;
    private final KafkaTemplate<String, String> kafkaTemplate;
    private final ObjectMapper kafkaObjectMapper;
    private final String activitiesTopic;
    private final String activitiesDltTopic;

    public DltReplayService(
            ConsumerFactory<String, String> consumerFactory,
            KafkaTemplate<String, String> kafkaTemplate,
            @Qualifier("kafkaObjectMapper") ObjectMapper kafkaObjectMapper,
            @Value("${fitquest.kafka.topics.activities:fitquest.activities}")
                    String activitiesTopic,
            @Value("${fitquest.kafka.topics.activities-dlt:fitquest.activities.DLT}")
                    String activitiesDltTopic) {
        this.consumerFactory = consumerFactory;
        this.kafkaTemplate = kafkaTemplate;
        this.kafkaObjectMapper = kafkaObjectMapper;
        this.activitiesTopic = activitiesTopic;
        this.activitiesDltTopic = activitiesDltTopic;
    }

    /** Inspect records currently on fitquest.activities.DLT without committing offsets. */
    public List<DltMessageResponse> inspectDltMessages(int limit) {
        int boundedLimit = Math.max(MIN_INSPECT_LIMIT, Math.min(MAX_INSPECT_LIMIT, limit));
        TopicPartition dltPartition = new TopicPartition(activitiesDltTopic, 0);
        List<DltMessageResponse> messages = new ArrayList<>();

        String inspectGroupId = "fitquest-dlt-inspector-" + UUID.randomUUID();
        try (Consumer<String, String> consumer =
                consumerFactory.createConsumer(inspectGroupId, "dlt-inspector")) {
            consumer.assign(List.of(dltPartition));
            Map<TopicPartition, Long> endOffsets = consumer.endOffsets(List.of(dltPartition));
            long endOffset = endOffsets.getOrDefault(dltPartition, 0L);
            if (endOffset == 0L) {
                return messages;
            }
            long startOffset = Math.max(0L, endOffset - boundedLimit);
            consumer.seek(dltPartition, startOffset);

            long deadline = System.currentTimeMillis() + 1500L;
            while (messages.size() < boundedLimit && System.currentTimeMillis() < deadline) {
                ConsumerRecords<String, String> records = consumer.poll(Duration.ofMillis(250));
                if (records.isEmpty()) {
                    break;
                }
                for (ConsumerRecord<String, String> record : records) {
                    if (messages.size() >= boundedLimit) {
                        break;
                    }
                    messages.add(toDltMessageResponse(record));
                }
            }
        }
        return messages;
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

        try {
            kafkaTemplate.send(record).get(SEND_TIMEOUT_SECONDS, TimeUnit.SECONDS);
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("Interrupted while replaying DLT event", ex);
        } catch (ExecutionException | TimeoutException ex) {
            throw new IllegalStateException(
                    "Failed to publish replayed event to topic '" + activitiesTopic + "'", ex);
        }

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
