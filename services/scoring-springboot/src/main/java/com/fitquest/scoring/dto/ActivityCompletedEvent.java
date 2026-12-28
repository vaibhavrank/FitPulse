package com.fitquest.scoring.dto;

import com.fasterxml.jackson.databind.PropertyNamingStrategies;
import com.fasterxml.jackson.databind.annotation.JsonNaming;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.PositiveOrZero;
import java.time.OffsetDateTime;
import java.util.UUID;

/**
 * Canonical ActivityCompletedEvent v1.0.0 matching
 * contracts/schemas/activity-completed.v1.schema.json.
 */
@JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
public record ActivityCompletedEvent(
        @NotNull(message = "event_id is required") UUID eventId,
        @NotNull(message = "schema_version is required")
                @Pattern(regexp = "^1\\.0\\.0$", message = "schema_version must be 1.0.0")
                String schemaVersion,
        @NotNull(message = "occurred_at is required") OffsetDateTime occurredAt,
        @NotNull(message = "user_id is required") UUID userId,
        @NotNull(message = "squad_id is required") UUID squadId,
        @NotNull(message = "activity_type is required") ActivityType activityType,
        @NotNull(message = "distance_meters is required")
                @PositiveOrZero(message = "distance_meters must be >= 0")
                Double distanceMeters,
        @NotNull(message = "duration_seconds is required")
                @Min(value = 1, message = "duration_seconds must be >= 1")
                Integer durationSeconds,
        @NotNull(message = "xp_earned is required")
                @PositiveOrZero(message = "xp_earned must be >= 0")
                Integer xpEarned)
        implements DomainEvent {

    public static final String EVENT_TYPE = "activity.completed";

    public enum ActivityType {
        RUN,
        WALK,
        CYCLING,
        HIIT,
        STAIRS
    }
}
