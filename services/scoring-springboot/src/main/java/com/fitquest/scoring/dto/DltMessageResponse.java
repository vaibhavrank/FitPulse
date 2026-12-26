package com.fitquest.scoring.dto;

import com.fasterxml.jackson.databind.PropertyNamingStrategies;
import com.fasterxml.jackson.databind.annotation.JsonNaming;
import java.time.Instant;
import java.util.Map;

/** Inspected dead-letter Kafka record returned by GET /api/v1/admin/dlt/messages. */
@JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
public record DltMessageResponse(
        String topic,
        int partition,
        long offset,
        Instant timestamp,
        String key,
        String payload,
        String traceId,
        String correlationId,
        String eventId,
        String exceptionClass,
        String exceptionMessage,
        Map<String, String> headers) {}
