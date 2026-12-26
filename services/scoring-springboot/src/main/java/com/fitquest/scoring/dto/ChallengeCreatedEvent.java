package com.fitquest.scoring.dto;

import com.fasterxml.jackson.databind.PropertyNamingStrategies;
import com.fasterxml.jackson.databind.annotation.JsonNaming;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import java.time.OffsetDateTime;
import java.util.UUID;

/**
 * Canonical ChallengeCreatedEvent v1.0.0 matching
 * contracts/schemas/challenge-created.v1.schema.json.
 */
@JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
public record ChallengeCreatedEvent(
        @NotNull(message = "event_id is required") UUID eventId,
        @NotNull(message = "schema_version is required")
                @Pattern(regexp = "^1\\.0\\.0$", message = "schema_version must be 1.0.0")
                String schemaVersion,
        @NotNull(message = "occurred_at is required") OffsetDateTime occurredAt,
        @NotNull(message = "user_id is required") UUID userId,
        @NotNull(message = "squad_id is required") UUID squadId,
        @NotNull(message = "title is required")
                @Size(min = 1, max = 50, message = "title must have 1 to 50 characters")
                String title,
        @NotNull(message = "goal_type is required") GoalType goalType,
        @NotNull(message = "target is required") @Positive(message = "target must be > 0")
                Double target,
        @NotNull(message = "starts_at is required") OffsetDateTime startsAt,
        @NotNull(message = "ends_at is required") OffsetDateTime endsAt)
        implements DomainEvent {

    public static final String EVENT_TYPE = "challenge.created";

    public enum GoalType {
        DISTANCE,
        XP,
        ACTIVITIES
    }
}
