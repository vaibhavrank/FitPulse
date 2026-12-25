package com.fitquest.scoring.service;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import org.junit.jupiter.api.Test;

class StreakCalculatorTest {

    private final StreakCalculator calculator = new StreakCalculator();

    @Test
    void firstActivityStartsStreakAtOne() {
        OffsetDateTime occurredAt = OffsetDateTime.of(2026, 12, 10, 12, 0, 0, 0, ZoneOffset.UTC);

        StreakCalculator.StreakResult result = calculator.calculate(0, null, occurredAt);

        assertThat(result.currentStreakDays()).isEqualTo(1);
        assertThat(result.lastActivityDate()).isEqualTo(LocalDate.of(2026, 12, 10));
    }

    @Test
    void sameDayActivityKeepsStreakUnchanged() {
        LocalDate lastDate = LocalDate.of(2026, 12, 10);
        OffsetDateTime occurredAt = OffsetDateTime.of(2026, 12, 10, 23, 30, 0, 0, ZoneOffset.UTC);

        StreakCalculator.StreakResult result = calculator.calculate(4, lastDate, occurredAt);

        assertThat(result.currentStreakDays()).isEqualTo(4);
        assertThat(result.lastActivityDate()).isEqualTo(lastDate);
    }

    @Test
    void nextConsecutiveDayIncrementsStreak() {
        LocalDate lastDate = LocalDate.of(2026, 12, 10);
        OffsetDateTime occurredAt =
                OffsetDateTime.of(2026, 12, 11, 0, 30, 0, 0, ZoneOffset.ofHours(5));

        // 2026-12-11T00:30+05:00 -> 2026-12-10T19:30Z (still 2026-12-10 UTC)
        StreakCalculator.StreakResult sameUtcDay = calculator.calculate(3, lastDate, occurredAt);
        assertThat(sameUtcDay.currentStreakDays()).isEqualTo(3);

        OffsetDateTime nextUtcDay = OffsetDateTime.of(2026, 12, 11, 6, 0, 0, 0, ZoneOffset.UTC);
        StreakCalculator.StreakResult incremented = calculator.calculate(3, lastDate, nextUtcDay);
        assertThat(incremented.currentStreakDays()).isEqualTo(4);
        assertThat(incremented.lastActivityDate()).isEqualTo(LocalDate.of(2026, 12, 11));
    }

    @Test
    void gapGreaterThanOneDayResetsStreakToOne() {
        LocalDate lastDate = LocalDate.of(2026, 12, 10);
        OffsetDateTime occurredAt = OffsetDateTime.of(2026, 12, 13, 9, 0, 0, 0, ZoneOffset.UTC);

        StreakCalculator.StreakResult result = calculator.calculate(7, lastDate, occurredAt);

        assertThat(result.currentStreakDays()).isEqualTo(1);
        assertThat(result.lastActivityDate()).isEqualTo(LocalDate.of(2026, 12, 13));
    }

    @Test
    void lateOutOfOrderPastEventPreservesCurrentStreakAndLastActivityDate() {
        LocalDate lastDate = LocalDate.of(2026, 12, 12);
        OffsetDateTime lateEvent = OffsetDateTime.of(2026, 12, 9, 8, 0, 0, 0, ZoneOffset.UTC);

        StreakCalculator.StreakResult result = calculator.calculate(5, lastDate, lateEvent);

        assertThat(result.currentStreakDays()).isEqualTo(5);
        assertThat(result.lastActivityDate()).isEqualTo(lastDate);
    }
}
