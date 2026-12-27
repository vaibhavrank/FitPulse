package com.fitquest.scoring.service;

import com.fitquest.scoring.dto.ActivityCompletedEvent;
import com.fitquest.scoring.entity.ProcessedEvent;
import com.fitquest.scoring.entity.SquadLeaderboard;
import com.fitquest.scoring.entity.SquadMemberStats;
import com.fitquest.scoring.entity.SquadMemberStatsId;
import com.fitquest.scoring.repository.ProcessedEventRepository;
import com.fitquest.scoring.repository.SquadLeaderboardRepository;
import com.fitquest.scoring.repository.SquadMemberStatsRepository;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Idempotent transactional scoring workflow for ActivityCompletedEvent messages. */
@Service
public class ActivityScoringService {

    private static final Logger log = LoggerFactory.getLogger(ActivityScoringService.class);

    private final ProcessedEventRepository processedEventRepository;
    private final SquadLeaderboardRepository squadLeaderboardRepository;
    private final SquadMemberStatsRepository squadMemberStatsRepository;
    private final StreakCalculator streakCalculator;
    private final ChallengeService challengeService;

    public ActivityScoringService(
            ProcessedEventRepository processedEventRepository,
            SquadLeaderboardRepository squadLeaderboardRepository,
            SquadMemberStatsRepository squadMemberStatsRepository,
            StreakCalculator streakCalculator,
            ChallengeService challengeService) {
        this.processedEventRepository = processedEventRepository;
        this.squadLeaderboardRepository = squadLeaderboardRepository;
        this.squadMemberStatsRepository = squadMemberStatsRepository;
        this.streakCalculator = streakCalculator;
        this.challengeService = challengeService;
    }

    /**
     * Process an ActivityCompletedEvent atomically with effective-once deduplication.
     *
     * @return {@code true} if the event mutated scoring state, {@code false} if skipped as
     *     duplicate
     */
    @Transactional
    public boolean processActivityCompleted(ActivityCompletedEvent event) {
        if (processedEventRepository.existsById(event.eventId())) {
            log.info(
                    "Skipping duplicate activity event event_id={} squad_id={}",
                    event.eventId(),
                    event.squadId());
            return false;
        }

        OffsetDateTime occurredAtUtc = event.occurredAt().withOffsetSameInstant(ZoneOffset.UTC);
        OffsetDateTime nowUtc = OffsetDateTime.now(ZoneOffset.UTC);

        // 1. Upsert SquadLeaderboard first to satisfy fk_member_squad on squad_member_stats.
        SquadLeaderboard leaderboard =
                squadLeaderboardRepository
                        .findById(event.squadId())
                        .orElseGet(() -> new SquadLeaderboard(event.squadId()));

        leaderboard.setTotalXp(leaderboard.getTotalXp() + event.xpEarned());
        leaderboard.setTotalDistanceMeters(
                leaderboard.getTotalDistanceMeters() + event.distanceMeters());
        leaderboard.setTotalActivities(leaderboard.getTotalActivities() + 1);

        StreakCalculator.StreakResult streak =
                streakCalculator.calculate(
                        leaderboard.getCurrentStreakDays(),
                        leaderboard.getLastActivityDate(),
                        occurredAtUtc);
        leaderboard.setCurrentStreakDays(streak.currentStreakDays());
        leaderboard.setLastActivityDate(streak.lastActivityDate());
        leaderboard.setUpdatedAt(nowUtc);
        squadLeaderboardRepository.saveAndFlush(leaderboard);

        // 2. Upsert SquadMemberStats for (squad_id, user_id).
        SquadMemberStatsId memberId = new SquadMemberStatsId(event.squadId(), event.userId());
        SquadMemberStats memberStats =
                squadMemberStatsRepository
                        .findById(memberId)
                        .orElseGet(() -> new SquadMemberStats(memberId));

        memberStats.setTotalXp(memberStats.getTotalXp() + event.xpEarned());
        memberStats.setTotalDistanceMeters(
                memberStats.getTotalDistanceMeters() + event.distanceMeters());
        memberStats.setActivitiesCount(memberStats.getActivitiesCount() + 1);

        OffsetDateTime currentLastActive = memberStats.getLastActiveAt();
        if (currentLastActive == null || occurredAtUtc.isAfter(currentLastActive)) {
            memberStats.setLastActiveAt(occurredAtUtc);
        }
        memberStats.setUpdatedAt(nowUtc);
        squadMemberStatsRepository.save(memberStats);

        // 3. Count towards challenges, while holding the leaderboard row updated above.
        challengeService.countActivity(event);

        // 4. Record event_id in processed_events at the end of the transaction.
        ProcessedEvent processedEvent =
                new ProcessedEvent(
                        event.eventId(),
                        ActivityCompletedEvent.EVENT_TYPE,
                        event.schemaVersion(),
                        event.squadId(),
                        occurredAtUtc,
                        nowUtc);
        processedEventRepository.save(processedEvent);

        log.info(
                "Processed activity event event_id={} squad_id={} user_id={} xp={} streak_days={}",
                event.eventId(),
                event.squadId(),
                event.userId(),
                event.xpEarned(),
                leaderboard.getCurrentStreakDays());
        return true;
    }
}
