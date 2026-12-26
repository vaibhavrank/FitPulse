package com.fitquest.scoring.service;

import com.fitquest.scoring.dto.ActivityCompletedEvent;
import com.fitquest.scoring.dto.ChallengeCreatedEvent;
import com.fitquest.scoring.dto.ChallengeResponse;
import com.fitquest.scoring.entity.ProcessedEvent;
import com.fitquest.scoring.repository.ChallengeRepository;
import com.fitquest.scoring.repository.ChallengeRepository.Completed;
import com.fitquest.scoring.repository.ProcessedEventRepository;
import com.fitquest.scoring.repository.SquadLeaderboardRepository;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/** Keeps squad challenges and completes each one once. */
@Service
public class ChallengeService {

    static final int MAX_RESULTS = 50;

    private static final Logger log = LoggerFactory.getLogger(ChallengeService.class);

    private final ProcessedEventRepository processedEventRepository;
    private final SquadLeaderboardRepository squadLeaderboardRepository;
    private final ChallengeRepository challengeRepository;
    private final NotificationService notificationService;

    public ChallengeService(
            ProcessedEventRepository processedEventRepository,
            SquadLeaderboardRepository squadLeaderboardRepository,
            ChallengeRepository challengeRepository,
            NotificationService notificationService) {
        this.processedEventRepository = processedEventRepository;
        this.squadLeaderboardRepository = squadLeaderboardRepository;
        this.challengeRepository = challengeRepository;
        this.notificationService = notificationService;
    }

    /** Add a challenge once. Activities that were scored before it arrived count too. */
    @Transactional
    public void processChallengeCreated(ChallengeCreatedEvent event) {
        if (processedEventRepository.existsById(event.eventId())) {
            log.info("Skipping duplicate challenge event event_id={}", event.eventId());
            return;
        }
        squadLeaderboardRepository.createIfMissing(event.squadId());
        squadLeaderboardRepository.lock(event.squadId());
        challengeRepository.addChallenge(event);
        announce(event.squadId(), challengeRepository.completeReached(event.squadId(), null));
        processedEventRepository.save(
                new ProcessedEvent(
                        event.eventId(),
                        ChallengeCreatedEvent.EVENT_TYPE,
                        event.schemaVersion(),
                        event.squadId(),
                        event.occurredAt().withOffsetSameInstant(ZoneOffset.UTC),
                        null));
    }

    /** Count an activity. The caller must already have updated the squad's leaderboard row. */
    @Transactional(propagation = Propagation.MANDATORY)
    public void countActivity(ActivityCompletedEvent event) {
        challengeRepository.addActivity(event);
        announce(
                event.squadId(),
                challengeRepository.completeReached(event.squadId(), event.occurredAt()));
    }

    @Transactional(readOnly = true)
    public List<ChallengeResponse> findBySquad(UUID squadId) {
        return challengeRepository.findBySquad(squadId, MAX_RESULTS);
    }

    private void announce(UUID squadId, List<Completed> challenges) {
        for (Completed challenge : challenges) {
            log.info("Challenge completed challenge_id={}", challenge.challengeId());
            notificationService.challengeCompleted(
                    squadId, challenge.challengeId(), challenge.title(), challenge.completedAt());
        }
    }
}
