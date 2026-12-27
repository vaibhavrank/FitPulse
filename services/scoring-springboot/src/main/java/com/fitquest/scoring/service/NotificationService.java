package com.fitquest.scoring.service;

import com.fitquest.scoring.dto.MemberUpdatedEvent;
import com.fitquest.scoring.push.PushSender;
import com.fitquest.scoring.repository.NotificationRepository;
import com.fitquest.scoring.repository.NotificationRepository.Kind;
import java.time.Duration;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.UUID;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * Decides which changes are worth an alert. Alerts are saved in the transaction that makes the
 * change, so none is sent for a change that failed and none is lost.
 */
@Service
public class NotificationService {

    /** Older news arrives with workouts that were synced late, and is not worth an alert. */
    static final Duration MAX_AGE = Duration.ofHours(24);

    private static final int MIN_STREAK_DAYS = 2;

    private final NotificationRepository repository;
    private final boolean enabled;

    public NotificationService(
            NotificationRepository repository, ObjectProvider<PushSender> pushSender) {
        this.repository = repository;
        this.enabled = pushSender.getIfAvailable() != null;
    }

    /** Remember a member's squads and phones, also while alerts are switched off. */
    @Transactional
    public void processMemberUpdated(MemberUpdatedEvent event) {
        repository.replaceMember(event);
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public void challengeCompleted(
            UUID squadId, UUID challengeId, String title, OffsetDateTime completedAt) {
        if (isNews(completedAt)) {
            repository.add(squadId, Kind.CHALLENGE_COMPLETED, title, "challenge:" + challengeId);
        }
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public void territoryLost(UUID squadId, UUID claimEventId, OffsetDateTime claimedAt) {
        if (isNews(claimedAt)) {
            repository.add(squadId, Kind.TERRITORY_LOST, "", "territory:" + claimEventId);
        }
    }

    /** Warn squads whose streak ends today unless someone is active. Safe to repeat. */
    @Transactional
    public void warnAboutStreaks() {
        if (enabled) {
            repository.addStreaksAtRisk(LocalDate.now(ZoneOffset.UTC), MIN_STREAK_DAYS);
        }
    }

    private boolean isNews(OffsetDateTime happenedAt) {
        return enabled && happenedAt.isAfter(OffsetDateTime.now().minus(MAX_AGE));
    }
}
