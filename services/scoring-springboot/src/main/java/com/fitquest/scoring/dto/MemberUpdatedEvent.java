package com.fitquest.scoring.dto;

import com.fasterxml.jackson.databind.PropertyNamingStrategies;
import com.fasterxml.jackson.databind.annotation.JsonNaming;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

/**
 * Canonical MemberUpdatedEvent v1.0.0 matching contracts/schemas/member-updated.v1.schema.json. It
 * holds everything the member has now and replaces all earlier events about them.
 */
@JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
public record MemberUpdatedEvent(
        @NotNull(message = "event_id is required") UUID eventId,
        @NotNull(message = "schema_version is required")
                @Pattern(regexp = "^1\\.0\\.0$", message = "schema_version must be 1.0.0")
                String schemaVersion,
        @NotNull(message = "occurred_at is required") OffsetDateTime occurredAt,
        @NotNull(message = "user_id is required") UUID userId,
        @NotNull(message = "squads is required")
                List<@NotNull(message = "squad is required") @Valid MemberSquad> squads,
        @NotNull(message = "device_tokens is required")
                List<
                                @NotBlank(message = "device token is required")
                                @Size(max = 1000, message = "device token is too long") String>
                        deviceTokens)
        implements DomainEvent {

    /** A member can be in several squads, so the event belongs to none. */
    @Override
    public UUID squadId() {
        return null;
    }

    @JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
    public record MemberSquad(
            @NotNull(message = "squad_id is required") UUID squadId,
            @NotBlank(message = "squad name is required") String name) {}
}
