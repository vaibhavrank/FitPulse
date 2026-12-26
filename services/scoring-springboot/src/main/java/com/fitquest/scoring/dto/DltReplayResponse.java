package com.fitquest.scoring.dto;

import com.fasterxml.jackson.databind.PropertyNamingStrategies;
import com.fasterxml.jackson.databind.annotation.JsonNaming;
import java.time.OffsetDateTime;
import java.util.UUID;

/** Confirmation response returned by POST /api/v1/admin/dlt/replay. */
@JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
public record DltReplayResponse(
        String status,
        String topic,
        String partitionKey,
        UUID eventId,
        String traceId,
        String correlationId,
        OffsetDateTime replayedAt) {}
