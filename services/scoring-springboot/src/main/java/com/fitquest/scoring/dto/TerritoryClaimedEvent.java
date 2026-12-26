package com.fitquest.scoring.dto;

import com.fasterxml.jackson.databind.PropertyNamingStrategies;
import com.fasterxml.jackson.databind.annotation.JsonNaming;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

/**
 * Canonical TerritoryClaimedEvent v1.0.0 matching
 * contracts/schemas/territory-claimed.v1.schema.json.
 */
@JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
public record TerritoryClaimedEvent(
        @NotNull(message = "event_id is required") UUID eventId,
        @NotNull(message = "schema_version is required")
                @Pattern(regexp = "^1\\.0\\.0$", message = "schema_version must be 1.0.0")
                String schemaVersion,
        @NotNull(message = "occurred_at is required") OffsetDateTime occurredAt,
        @NotNull(message = "user_id is required") UUID userId,
        @NotNull(message = "squad_id is required") UUID squadId,
        @NotNull(message = "territory_id is required")
                @Size(min = 3, max = 128, message = "territory_id must have 3 to 128 characters")
                String territoryId,
        @NotNull(message = "polygon_coordinates is required")
                @Size(min = 4, message = "polygon_coordinates must have at least 4 points")
                List<
                                @NotNull(message = "point is required")
                                        @Size(
                                                min = 2,
                                                max = 2,
                                                message = "point must be [longitude, latitude]")
                                        List<
                                        @NotNull(message = "coordinate is required") Double>>
                        polygonCoordinates)
        implements DomainEvent {

    public static final String EVENT_TYPE = "territory.claimed";
}
