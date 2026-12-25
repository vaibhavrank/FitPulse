package com.fitquest.scoring.dto;

import com.fasterxml.jackson.databind.PropertyNamingStrategies;
import com.fasterxml.jackson.databind.annotation.JsonNaming;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.UUID;

/** Response payload for GET /api/v1/challenges/{squadId}/progress. */
@JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
public record SquadChallengeProgressResponse(
        UUID squadId,
        long totalXp,
        double totalDistanceMeters,
        int totalActivities,
        int territoriesControlled,
        int currentStreakDays,
        LocalDate lastActivityDate,
        long activeMemberCount,
        OffsetDateTime updatedAt) {}
