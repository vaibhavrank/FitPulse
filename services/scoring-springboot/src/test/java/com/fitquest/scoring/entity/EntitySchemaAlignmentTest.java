package com.fitquest.scoring.entity;

import static org.assertj.core.api.Assertions.assertThat;

import com.fitquest.scoring.repository.SquadMemberStatsRepository;
import jakarta.persistence.Table;
import java.lang.reflect.Method;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.data.jpa.repository.Query;

class EntitySchemaAlignmentTest {

    @Test
    void entitiesMapToExpectedScoringSchemaTables() {
        Table processedTable = ProcessedEvent.class.getAnnotation(Table.class);
        Table leaderboardTable = SquadLeaderboard.class.getAnnotation(Table.class);
        Table memberStatsTable = SquadMemberStats.class.getAnnotation(Table.class);

        assertThat(processedTable.schema()).isEqualTo("scoring");
        assertThat(processedTable.name()).isEqualTo("processed_events");

        assertThat(leaderboardTable.schema()).isEqualTo("scoring");
        assertThat(leaderboardTable.name()).isEqualTo("squad_leaderboards");

        assertThat(memberStatsTable.schema()).isEqualTo("scoring");
        assertThat(memberStatsTable.name()).isEqualTo("squad_member_stats");
    }

    @Test
    void squadMemberStatsIdImplementsValueEquality() {
        UUID squadId = UUID.randomUUID();
        UUID userId = UUID.randomUUID();

        SquadMemberStatsId first = new SquadMemberStatsId(squadId, userId);
        SquadMemberStatsId second = new SquadMemberStatsId(squadId, userId);
        SquadMemberStatsId different = new SquadMemberStatsId(squadId, UUID.randomUUID());

        assertThat(first).isEqualTo(second).hasSameHashCodeAs(second);
        assertThat(first).isNotEqualTo(different);
    }

    @Test
    void entityConstructorsInitializeDefaultsSafely() {
        UUID eventId = UUID.randomUUID();
        UUID squadId = UUID.randomUUID();
        UUID userId = UUID.randomUUID();
        OffsetDateTime occurredAt = OffsetDateTime.of(2026, 12, 10, 12, 30, 0, 0, ZoneOffset.UTC);

        ProcessedEvent event =
                new ProcessedEvent(
                        eventId, "activity.completed", "1.0.0", squadId, occurredAt, null);
        SquadLeaderboard leaderboard = new SquadLeaderboard(squadId);
        SquadMemberStats memberStats = new SquadMemberStats(squadId, userId);

        assertThat(event.getEventId()).isEqualTo(eventId);
        assertThat(event.getProcessedAt()).isNotNull();

        assertThat(leaderboard.getSquadId()).isEqualTo(squadId);
        assertThat(leaderboard.getTotalXp()).isZero();
        assertThat(leaderboard.getTotalDistanceMeters()).isZero();
        assertThat(leaderboard.getTotalActivities()).isZero();
        assertThat(leaderboard.getTerritoriesControlled()).isZero();
        assertThat(leaderboard.getCurrentStreakDays()).isZero();

        assertThat(memberStats.getSquadId()).isEqualTo(squadId);
        assertThat(memberStats.getUserId()).isEqualTo(userId);
        assertThat(memberStats.getActivitiesCount()).isZero();
    }

    @Test
    void rankedMembersQueryOrdersByTotalXpDescThenLastActiveAtAsc() throws Exception {
        Method method =
                SquadMemberStatsRepository.class.getMethod(
                        "findRankedMembersBySquadId", UUID.class);
        Query query = method.getAnnotation(Query.class);

        assertThat(query).isNotNull();
        assertThat(query.value()).contains("ORDER BY m.totalXp DESC, m.lastActiveAt ASC");
    }
}
