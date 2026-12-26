package com.fitquest.scoring.consumer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;

import com.fitquest.scoring.config.JacksonConfig;
import com.fitquest.scoring.dto.ActivityCompletedEvent;
import com.fitquest.scoring.service.ActivityScoringService;
import jakarta.validation.Validation;
import jakarta.validation.Validator;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.slf4j.MDC;

@ExtendWith(MockitoExtension.class)
class ActivityEventConsumerTest {

    @Mock private ActivityScoringService scoringService;

    private ActivityEventConsumer consumer;

    @BeforeEach
    void setUp() {
        Validator validator = Validation.buildDefaultValidatorFactory().getValidator();
        consumer =
                new ActivityEventConsumer(
                        new JacksonConfig().kafkaObjectMapper(), validator, scoringService);
    }

    @AfterEach
    void tearDown() {
        MDC.clear();
    }

    @Test
    void consumesValidJsonPropagatesMdcHeadersAndClearsMdcAfterward() {
        String eventId = "550e8400-e29b-41d4-a716-446655440000";
        String squadId = "987fcdeb-51a2-43d7-9012-345678901234";
        String payload =
                """
                {
                  "event_id": "550e8400-e29b-41d4-a716-446655440000",
                  "schema_version": "1.0.0",
                  "occurred_at": "2026-12-10T12:30:00Z",
                  "user_id": "123e4567-e89b-12d3-a456-426614174001",
                  "squad_id": "987fcdeb-51a2-43d7-9012-345678901234",
                  "activity_type": "RUN",
                  "distance_meters": 5240.5,
                  "duration_seconds": 1680,
                  "xp_earned": 524
                }
                """;
        ConsumerRecord<String, String> record =
                new ConsumerRecord<>("fitquest.activities", 0, 1L, squadId, payload);
        record.headers().add("trace_id", "trace-abc".getBytes(StandardCharsets.UTF_8));
        record.headers().add("correlation_id", "corr-xyz".getBytes(StandardCharsets.UTF_8));
        record.headers().add("event_id", eventId.getBytes(StandardCharsets.UTF_8));

        AtomicReference<String> capturedTraceId = new AtomicReference<>();
        AtomicReference<String> capturedCorrelationId = new AtomicReference<>();
        AtomicReference<String> capturedEventId = new AtomicReference<>();
        AtomicReference<String> capturedSquadId = new AtomicReference<>();

        doAnswer(
                        invocation -> {
                            capturedTraceId.set(MDC.get("trace_id"));
                            capturedCorrelationId.set(MDC.get("correlation_id"));
                            capturedEventId.set(MDC.get("event_id"));
                            capturedSquadId.set(MDC.get("squad_id"));
                            return true;
                        })
                .when(scoringService)
                .processActivityCompleted(any(ActivityCompletedEvent.class));

        consumer.consume(record);

        ArgumentCaptor<ActivityCompletedEvent> captor =
                ArgumentCaptor.forClass(ActivityCompletedEvent.class);
        verify(scoringService).processActivityCompleted(captor.capture());

        assertThat(captor.getValue().eventId()).isEqualTo(UUID.fromString(eventId));
        assertThat(captor.getValue().squadId()).isEqualTo(UUID.fromString(squadId));
        assertThat(capturedTraceId.get()).isEqualTo("trace-abc");
        assertThat(capturedCorrelationId.get()).isEqualTo("corr-xyz");
        assertThat(capturedEventId.get()).isEqualTo(eventId);
        assertThat(capturedSquadId.get()).isEqualTo(squadId);

        assertThat(MDC.get("trace_id")).isNull();
        assertThat(MDC.get("correlation_id")).isNull();
        assertThat(MDC.get("event_id")).isNull();
        assertThat(MDC.get("squad_id")).isNull();
    }

    @Test
    void rejectsInvalidSchemaVersionAndStillClearsMdc() {
        String payload =
                """
                {
                  "event_id": "550e8400-e29b-41d4-a716-446655440000",
                  "schema_version": "2.0.0",
                  "occurred_at": "2026-12-10T12:30:00Z",
                  "user_id": "123e4567-e89b-12d3-a456-426614174001",
                  "squad_id": "987fcdeb-51a2-43d7-9012-345678901234",
                  "activity_type": "RUN",
                  "distance_meters": 5240.5,
                  "duration_seconds": 1680,
                  "xp_earned": 524
                }
                """;
        ConsumerRecord<String, String> record =
                new ConsumerRecord<>(
                        "fitquest.activities",
                        0,
                        2L,
                        "987fcdeb-51a2-43d7-9012-345678901234",
                        payload);
        record.headers().add("trace_id", "trace-bad".getBytes(StandardCharsets.UTF_8));

        assertThatThrownBy(() -> consumer.consume(record))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("schemaVersion");

        verifyNoInteractions(scoringService);
        assertThat(MDC.get("trace_id")).isNull();
        assertThat(MDC.get("squad_id")).isNull();
    }

    @Test
    void rejectsMalformedJsonAndDoesNotInvokeScoringService() {
        ConsumerRecord<String, String> record =
                new ConsumerRecord<>("fitquest.activities", 0, 3L, "squad-key", "{bad-json");

        assertThatThrownBy(() -> consumer.consume(record))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("Invalid ActivityCompletedEvent JSON payload");

        verifyNoInteractions(scoringService);
    }
}
