package com.fitquest.scoring.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.fitquest.scoring.dto.ActivityCompletedEvent;
import com.fitquest.scoring.entity.ProcessedEvent;
import com.fitquest.scoring.entity.SquadLeaderboard;
import com.fitquest.scoring.entity.SquadMemberStats;
import com.fitquest.scoring.entity.SquadMemberStatsId;
import com.fitquest.scoring.repository.ProcessedEventRepository;
import com.fitquest.scoring.repository.SquadLeaderboardRepository;
import com.fitquest.scoring.repository.SquadMemberStatsRepository;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InOrder;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

@ExtendWith(MockitoExtension.class)
class ActivityScoringServiceTest {

    @Mock private ProcessedEventRepository processedEventRepository;
    @Mock private SquadLeaderboardRepository squadLeaderboardRepository;
    @Mock private SquadMemberStatsRepository squadMemberStatsRepository;

    @Mock private ChallengeService challengeService;

    private ActivityScoringService service;

    @BeforeEach
    void setUp() {
        service =
                new ActivityScoringService(
                        processedEventRepository,
                        squadLeaderboardRepository,
                        squadMemberStatsRepository,
                        new StreakCalculator(),
                        challengeService);
    }

    @Test
    void skipsDuplicateEventWithoutMutatingRepositories() {
        ActivityCompletedEvent event =
                sampleEvent(OffsetDateTime.of(2026, 12, 10, 12, 0, 0, 0, ZoneOffset.UTC));
        when(processedEventRepository.existsById(event.eventId())).thenReturn(true);

        boolean processed = service.processActivityCompleted(event);

        assertThat(processed).isFalse();
        verify(processedEventRepository).existsById(event.eventId());
        verifyNoInteractions(
                squadLeaderboardRepository, squadMemberStatsRepository, challengeService);
    }

    @Test
    void initializesNewSquadInFkSafeOrderAndRecordsProcessedEvent() {
        OffsetDateTime occurredAt = OffsetDateTime.of(2026, 12, 10, 12, 30, 0, 0, ZoneOffset.UTC);
        ActivityCompletedEvent event = sampleEvent(occurredAt);
        when(processedEventRepository.existsById(event.eventId())).thenReturn(false);
        when(squadLeaderboardRepository.findById(event.squadId())).thenReturn(Optional.empty());
        when(squadMemberStatsRepository.findById(any(SquadMemberStatsId.class)))
                .thenReturn(Optional.empty());

        boolean processed = service.processActivityCompleted(event);

        assertThat(processed).isTrue();
        InOrder order =
                inOrder(
                        squadLeaderboardRepository,
                        squadMemberStatsRepository,
                        processedEventRepository);
        ArgumentCaptor<SquadLeaderboard> leaderboardCaptor =
                ArgumentCaptor.forClass(SquadLeaderboard.class);
        ArgumentCaptor<SquadMemberStats> memberCaptor =
                ArgumentCaptor.forClass(SquadMemberStats.class);
        ArgumentCaptor<ProcessedEvent> processedCaptor =
                ArgumentCaptor.forClass(ProcessedEvent.class);

        order.verify(squadLeaderboardRepository).saveAndFlush(leaderboardCaptor.capture());
        order.verify(squadMemberStatsRepository).save(memberCaptor.capture());
        order.verify(processedEventRepository).save(processedCaptor.capture());

        SquadLeaderboard savedLeaderboard = leaderboardCaptor.getValue();
        assertThat(savedLeaderboard.getSquadId()).isEqualTo(event.squadId());
        assertThat(savedLeaderboard.getTotalXp()).isEqualTo(524L);
        assertThat(savedLeaderboard.getTotalDistanceMeters()).isEqualTo(5240.5);
        assertThat(savedLeaderboard.getTotalActivities()).isEqualTo(1);
        assertThat(savedLeaderboard.getCurrentStreakDays()).isEqualTo(1);
        assertThat(savedLeaderboard.getLastActivityDate()).isEqualTo(LocalDate.of(2026, 12, 10));

        SquadMemberStats savedMember = memberCaptor.getValue();
        assertThat(savedMember.getSquadId()).isEqualTo(event.squadId());
        assertThat(savedMember.getUserId()).isEqualTo(event.userId());
        assertThat(savedMember.getTotalXp()).isEqualTo(524L);
        assertThat(savedMember.getTotalDistanceMeters()).isEqualTo(5240.5);
        assertThat(savedMember.getActivitiesCount()).isEqualTo(1);
        assertThat(savedMember.getLastActiveAt()).isEqualTo(occurredAt);

        ProcessedEvent savedProcessed = processedCaptor.getValue();
        assertThat(savedProcessed.getEventId()).isEqualTo(event.eventId());
        assertThat(savedProcessed.getEventType()).isEqualTo("activity.completed");
        assertThat(savedProcessed.getSchemaVersion()).isEqualTo("1.0.0");
        assertThat(savedProcessed.getSquadId()).isEqualTo(event.squadId());
        assertThat(savedProcessed.getOccurredAt()).isEqualTo(occurredAt);
    }

    @Test
    void lateOutOfOrderEventCreditsMetricsWithoutRegressingStreakOrLastActiveAt() {
        UUID squadId = UUID.randomUUID();
        UUID userId = UUID.randomUUID();
        OffsetDateTime newerTimestamp =
                OffsetDateTime.of(2026, 12, 12, 18, 0, 0, 0, ZoneOffset.UTC);
        OffsetDateTime olderTimestamp = OffsetDateTime.of(2026, 12, 10, 8, 0, 0, 0, ZoneOffset.UTC);

        SquadLeaderboard existingLeaderboard = new SquadLeaderboard(squadId);
        existingLeaderboard.setTotalXp(1000L);
        existingLeaderboard.setTotalDistanceMeters(10000.0);
        existingLeaderboard.setTotalActivities(2);
        existingLeaderboard.setCurrentStreakDays(5);
        existingLeaderboard.setLastActivityDate(LocalDate.of(2026, 12, 12));

        SquadMemberStats existingMember = new SquadMemberStats(squadId, userId);
        existingMember.setTotalXp(600L);
        existingMember.setTotalDistanceMeters(6000.0);
        existingMember.setActivitiesCount(1);
        existingMember.setLastActiveAt(newerTimestamp);

        ActivityCompletedEvent lateEvent =
                new ActivityCompletedEvent(
                        UUID.randomUUID(),
                        "1.0.0",
                        olderTimestamp,
                        userId,
                        squadId,
                        ActivityCompletedEvent.ActivityType.RUN,
                        3000.0,
                        1200,
                        300);

        when(processedEventRepository.existsById(lateEvent.eventId())).thenReturn(false);
        when(squadLeaderboardRepository.findById(squadId))
                .thenReturn(Optional.of(existingLeaderboard));
        when(squadMemberStatsRepository.findById(new SquadMemberStatsId(squadId, userId)))
                .thenReturn(Optional.of(existingMember));

        boolean processed = service.processActivityCompleted(lateEvent);

        assertThat(processed).isTrue();
        assertThat(existingLeaderboard.getTotalXp()).isEqualTo(1300L);
        assertThat(existingLeaderboard.getTotalDistanceMeters()).isEqualTo(13000.0);
        assertThat(existingLeaderboard.getTotalActivities()).isEqualTo(3);
        assertThat(existingLeaderboard.getCurrentStreakDays()).isEqualTo(5);
        assertThat(existingLeaderboard.getLastActivityDate()).isEqualTo(LocalDate.of(2026, 12, 12));

        assertThat(existingMember.getTotalXp()).isEqualTo(900L);
        assertThat(existingMember.getActivitiesCount()).isEqualTo(2);
        assertThat(existingMember.getLastActiveAt()).isEqualTo(newerTimestamp);
    }

    @Test
    void aggregatesMultipleMembersWithinSameSquad() {
        UUID squadId = UUID.randomUUID();
        UUID userA = UUID.randomUUID();
        UUID userB = UUID.randomUUID();
        OffsetDateTime day1 = OffsetDateTime.of(2026, 12, 10, 8, 0, 0, 0, ZoneOffset.UTC);
        OffsetDateTime day2 = OffsetDateTime.of(2026, 12, 11, 9, 0, 0, 0, ZoneOffset.UTC);

        SquadLeaderboard leaderboard = new SquadLeaderboard(squadId);
        SquadMemberStats statsA = new SquadMemberStats(squadId, userA);
        SquadMemberStats statsB = new SquadMemberStats(squadId, userB);

        ActivityCompletedEvent eventA =
                new ActivityCompletedEvent(
                        UUID.randomUUID(),
                        "1.0.0",
                        day1,
                        userA,
                        squadId,
                        ActivityCompletedEvent.ActivityType.RUN,
                        5000.0,
                        1500,
                        500);
        ActivityCompletedEvent eventB =
                new ActivityCompletedEvent(
                        UUID.randomUUID(),
                        "1.0.0",
                        day2,
                        userB,
                        squadId,
                        ActivityCompletedEvent.ActivityType.CYCLING,
                        10000.0,
                        1800,
                        700);

        when(processedEventRepository.existsById(eventA.eventId())).thenReturn(false);
        when(processedEventRepository.existsById(eventB.eventId())).thenReturn(false);
        when(squadLeaderboardRepository.findById(squadId)).thenReturn(Optional.of(leaderboard));
        when(squadMemberStatsRepository.findById(new SquadMemberStatsId(squadId, userA)))
                .thenReturn(Optional.of(statsA));
        when(squadMemberStatsRepository.findById(new SquadMemberStatsId(squadId, userB)))
                .thenReturn(Optional.of(statsB));

        assertThat(service.processActivityCompleted(eventA)).isTrue();
        assertThat(service.processActivityCompleted(eventB)).isTrue();

        assertThat(leaderboard.getTotalXp()).isEqualTo(1200L);
        assertThat(leaderboard.getTotalDistanceMeters()).isEqualTo(15000.0);
        assertThat(leaderboard.getTotalActivities()).isEqualTo(2);
        assertThat(leaderboard.getCurrentStreakDays()).isEqualTo(2);
        assertThat(leaderboard.getLastActivityDate()).isEqualTo(LocalDate.of(2026, 12, 11));

        assertThat(statsA.getTotalXp()).isEqualTo(500L);
        assertThat(statsA.getActivitiesCount()).isEqualTo(1);
        assertThat(statsB.getTotalXp()).isEqualTo(700L);
        assertThat(statsB.getActivitiesCount()).isEqualTo(1);
    }

    private ActivityCompletedEvent sampleEvent(OffsetDateTime occurredAt) {
        return new ActivityCompletedEvent(
                UUID.randomUUID(),
                "1.0.0",
                occurredAt,
                UUID.randomUUID(),
                UUID.randomUUID(),
                ActivityCompletedEvent.ActivityType.RUN,
                5240.5,
                1680,
                524);
    }
}
