package com.fitquest.scoring.config;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class JacksonConfigTest {

    private final JacksonConfig config = new JacksonConfig();

    record SampleEvent(
            UUID eventId,
            String schemaVersion,
            OffsetDateTime occurredAt,
            UUID userId,
            UUID squadId,
            String activityType,
            double distanceMeters,
            int durationSeconds,
            int xpEarned) {}

    @Test
    void kafkaObjectMapperDeserializesSnakeCaseFastApiPayloadWithoutTypeHeaders() throws Exception {
        ObjectMapper kafkaMapper = config.kafkaObjectMapper();
        String json =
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

        SampleEvent event = kafkaMapper.readValue(json, SampleEvent.class);

        assertThat(event.eventId())
                .isEqualTo(UUID.fromString("550e8400-e29b-41d4-a716-446655440000"));
        assertThat(event.schemaVersion()).isEqualTo("1.0.0");
        assertThat(event.occurredAt())
                .isEqualTo(OffsetDateTime.of(2026, 12, 10, 12, 30, 0, 0, ZoneOffset.UTC));
        assertThat(event.squadId())
                .isEqualTo(UUID.fromString("987fcdeb-51a2-43d7-9012-345678901234"));
        assertThat(event.distanceMeters()).isEqualTo(5240.5);
        assertThat(event.durationSeconds()).isEqualTo(1680);
        assertThat(event.xpEarned()).isEqualTo(524);
    }

    @Test
    void primaryObjectMapperSerializesDatesAsIso8601Strings() throws Exception {
        ObjectMapper mapper = config.objectMapper();
        OffsetDateTime timestamp = OffsetDateTime.of(2026, 12, 10, 12, 30, 0, 0, ZoneOffset.UTC);

        String serialized = mapper.writeValueAsString(timestamp);

        assertThat(serialized).isEqualTo("\"2026-12-10T12:30:00Z\"");
    }
}
