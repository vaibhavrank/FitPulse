package com.fitquest.scoring.dto;

import com.fasterxml.jackson.databind.PropertyNamingStrategies;
import com.fasterxml.jackson.databind.annotation.JsonNaming;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;

/** Operator request body for POST /api/v1/admin/dlt/replay. */
@JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
public record DltReplayRequest(
        @NotNull(message = "payload is required") @Valid ActivityCompletedEvent payload,
        String traceId,
        String correlationId) {}
