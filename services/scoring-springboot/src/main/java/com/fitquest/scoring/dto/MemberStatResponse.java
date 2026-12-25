package com.fitquest.scoring.dto;

import com.fasterxml.jackson.databind.PropertyNamingStrategies;
import com.fasterxml.jackson.databind.annotation.JsonNaming;
import java.time.OffsetDateTime;
import java.util.UUID;

/** Ranked member contribution entry within a squad leaderboard response. */
@JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
public record MemberStatResponse(
        int rank,
        UUID userId,
        long totalXp,
        double totalDistanceMeters,
        int activitiesCount,
        OffsetDateTime lastActiveAt) {}
