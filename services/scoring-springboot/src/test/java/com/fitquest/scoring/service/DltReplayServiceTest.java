package com.fitquest.scoring.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.fitquest.scoring.config.JacksonConfig;
import com.fitquest.scoring.dto.ActivityCompletedEvent;
import com.fitquest.scoring.dto.DltMessageResponse;
import com.fitquest.scoring.dto.DltReplayRequest;
import com.fitquest.scoring.dto.DltReplayResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import org.apache.kafka.clients.consumer.Consumer;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.apache.kafka.clients.consumer.ConsumerRecords;
import org.apache.kafka.clients.producer.ProducerRecord;
import org.apache.kafka.common.TopicPartition;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.kafka.core.ConsumerFactory;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.kafka.support.SendResult;

class DltReplayServiceTest {

    private ConsumerFactory<String, String> consumerFactory;
    private KafkaTemplate<String, String> kafkaTemplate;
    private DltReplayService service;

    @BeforeEach
    @SuppressWarnings("unchecked")
    void setUp() {
        consumerFactory = mock(ConsumerFactory.class);
        kafkaTemplate = mock(KafkaTemplate.class);
        service =
                new DltReplayService(
                        new KafkaActivityQueue(
                                consumerFactory, kafkaTemplate, "fitquest.activities.DLT"),
                        new JacksonConfig().kafkaObjectMapper(),
                        "fitquest.activities");
    }

    @Test
    @SuppressWarnings("unchecked")
    void replayEventPublishesToActivitiesTopicWithSquadKeyAndObservabilityHeaders() {
        SendResult<String, String> sendResult = mock(SendResult.class);
        when(kafkaTemplate.send(any(ProducerRecord.class)))
                .thenReturn(CompletableFuture.completedFuture(sendResult));

        UUID eventId = UUID.randomUUID();
        UUID squadId = UUID.randomUUID();
        UUID userId = UUID.randomUUID();
        OffsetDateTime occurredAt = OffsetDateTime.of(2026, 12, 26, 8, 0, 0, 0, ZoneOffset.UTC);

        ActivityCompletedEvent event =
                new ActivityCompletedEvent(
                        eventId,
                        "1.0.0",
                        occurredAt,
                        userId,
                        squadId,
                        ActivityCompletedEvent.ActivityType.RUN,
                        5000.0,
                        1500,
                        500);
        DltReplayRequest request = new DltReplayRequest(event, "trace-replay-1", "corr-replay-1");

        DltReplayResponse response = service.replayEvent(request);

        assertThat(response.status()).isEqualTo("replayed");
        assertThat(response.topic()).isEqualTo("fitquest.activities");
        assertThat(response.partitionKey()).isEqualTo(squadId.toString());
        assertThat(response.eventId()).isEqualTo(eventId);
        assertThat(response.traceId()).isEqualTo("trace-replay-1");
        assertThat(response.correlationId()).isEqualTo("corr-replay-1");
        assertThat(response.replayedAt()).isNotNull();

        ArgumentCaptor<ProducerRecord<String, String>> captor =
                ArgumentCaptor.forClass(ProducerRecord.class);
        verify(kafkaTemplate).send(captor.capture());

        ProducerRecord<String, String> record = captor.getValue();
        assertThat(record.topic()).isEqualTo("fitquest.activities");
        assertThat(record.key()).isEqualTo(squadId.toString());
        assertThat(header(record, "trace_id")).isEqualTo("trace-replay-1");
        assertThat(header(record, "correlation_id")).isEqualTo("corr-replay-1");
        assertThat(header(record, "event_id")).isEqualTo(eventId.toString());
        assertThat(header(record, "event_type")).isEqualTo("activity.completed");
        assertThat(header(record, "schema_version")).isEqualTo("1.0.0");
        assertThat(header(record, "replayed_from_dlt")).isEqualTo("true");
        assertThat(header(record, "replayed_at")).isNotBlank();
    }

    @Test
    @SuppressWarnings("unchecked")
    void inspectDltMessagesReadsHeadersWithoutCommittingOffsets() {
        Consumer<String, String> consumer = mock(Consumer.class);
        when(consumerFactory.createConsumer(anyString(), anyString())).thenReturn(consumer);

        TopicPartition dltPartition = new TopicPartition("fitquest.activities.DLT", 0);
        when(consumer.endOffsets(List.of(dltPartition))).thenReturn(Map.of(dltPartition, 1L));

        ConsumerRecord<String, String> dltRecord =
                new ConsumerRecord<>("fitquest.activities.DLT", 0, 0L, "squad-xyz", "{bad-json");
        dltRecord.headers().add("trace_id", "trace-dlt".getBytes(StandardCharsets.UTF_8));
        dltRecord.headers().add("correlation_id", "corr-dlt".getBytes(StandardCharsets.UTF_8));
        dltRecord.headers().add("event_id", "evt-dlt".getBytes(StandardCharsets.UTF_8));
        dltRecord
                .headers()
                .add(
                        "kafka_dlt-exception-fqcn",
                        "java.lang.IllegalArgumentException".getBytes(StandardCharsets.UTF_8));
        dltRecord
                .headers()
                .add(
                        "kafka_dlt-exception-message",
                        "Invalid JSON".getBytes(StandardCharsets.UTF_8));

        when(consumer.poll(any(Duration.class)))
                .thenReturn(new ConsumerRecords<>(Map.of(dltPartition, List.of(dltRecord))))
                .thenReturn(ConsumerRecords.empty());

        List<DltMessageResponse> messages = service.inspectDltMessages(10);

        assertThat(messages).hasSize(1);
        DltMessageResponse msg = messages.get(0);
        assertThat(msg.topic()).isEqualTo("fitquest.activities.DLT");
        assertThat(msg.partition()).isZero();
        assertThat(msg.offset()).isZero();
        assertThat(msg.key()).isEqualTo("squad-xyz");
        assertThat(msg.payload()).isEqualTo("{bad-json");
        assertThat(msg.traceId()).isEqualTo("trace-dlt");
        assertThat(msg.correlationId()).isEqualTo("corr-dlt");
        assertThat(msg.eventId()).isEqualTo("evt-dlt");
        assertThat(msg.exceptionClass()).isEqualTo("java.lang.IllegalArgumentException");
        assertThat(msg.exceptionMessage()).isEqualTo("Invalid JSON");

        verify(consumer, never()).commitSync();
        verify(consumer, never()).commitAsync();
    }

    private String header(ProducerRecord<String, String> record, String key) {
        return new String(record.headers().lastHeader(key).value(), StandardCharsets.UTF_8);
    }
}
