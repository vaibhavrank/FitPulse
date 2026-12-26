package com.fitquest.scoring.dto;

import com.fasterxml.jackson.databind.PropertyNamingStrategies;
import com.fasterxml.jackson.databind.annotation.JsonNaming;
import com.fitquest.scoring.dto.ChallengeCreatedEvent.GoalType;
import java.time.OffsetDateTime;
import java.util.UUID;

/** A squad goal and how far the squad has come. Distances are in metres. */
@JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
public record ChallengeResponse(
        UUID challengeId,
        String title,
        GoalType goalType,
        double target,
        double progress,
        OffsetDateTime startsAt,
        OffsetDateTime endsAt,
        OffsetDateTime completedAt) {}
