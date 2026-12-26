package com.fitquest.scoring.dto;

import com.fasterxml.jackson.databind.PropertyNamingStrategies;
import com.fasterxml.jackson.databind.annotation.JsonNaming;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

/** A map area and the squad that controls it. Leaves out who claimed it. */
@JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
public record TerritoryResponse(
        String territoryId, UUID squadId, OffsetDateTime claimedAt, List<List<Double>> boundary) {}
