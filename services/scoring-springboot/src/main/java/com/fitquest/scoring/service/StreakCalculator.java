package com.fitquest.scoring.service;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Objects;
import org.springframework.stereotype.Component;

/** Calculates squad streaks strictly from event-time occurred_at in UTC. */
@Component
public class StreakCalculator {

    public record StreakResult(int currentStreakDays, LocalDate lastActivityDate) {}

    /**
     * Compute the next streak state for a squad based on the event's UTC activity date.
     * Out-of-order past events never regress the current streak or last_activity_date.
     */
    public StreakResult calculate(
            int currentStreakDays, LocalDate lastActivityDate, OffsetDateTime occurredAt) {
        Objects.requireNonNull(occurredAt, "occurredAt must not be null");
        LocalDate activityDate = occurredAt.withOffsetSameInstant(ZoneOffset.UTC).toLocalDate();

        if (lastActivityDate == null) {
            return new StreakResult(1, activityDate);
        }
        if (activityDate.isBefore(lastActivityDate)) {
            return new StreakResult(currentStreakDays, lastActivityDate);
        }
        if (activityDate.isEqual(lastActivityDate)) {
            return new StreakResult(currentStreakDays, lastActivityDate);
        }
        if (activityDate.isEqual(lastActivityDate.plusDays(1))) {
            return new StreakResult(currentStreakDays + 1, activityDate);
        }
        return new StreakResult(1, activityDate);
    }
}
