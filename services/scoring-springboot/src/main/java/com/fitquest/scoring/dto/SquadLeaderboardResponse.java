package com.fitquest.scoring.dto;

import com.fasterxml.jackson.databind.PropertyNamingStrategies;
import com.fasterxml.jackson.databind.annotation.JsonNaming;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

/** Response payload for GET /api/v1/leaderboards/{squadId}. */
@JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
public record SquadLeaderboardResponse(
        UUID squadId,
        long totalXp,
        double totalDistanceMeters,
        int totalActivities,
        int territoriesControlled,
        int currentStreakDays,
        LocalDate lastActivityDate,
        List<MemberStatResponse> members,
        OffsetDateTime updatedAt) {}
