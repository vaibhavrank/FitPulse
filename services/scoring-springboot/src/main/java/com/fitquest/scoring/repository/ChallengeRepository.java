package com.fitquest.scoring.repository;

import com.fitquest.scoring.dto.ActivityCompletedEvent;
import com.fitquest.scoring.dto.ChallengeCreatedEvent;
import com.fitquest.scoring.dto.ChallengeCreatedEvent.GoalType;
import com.fitquest.scoring.dto.ChallengeResponse;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/**
 * Squad challenges and the activities that count towards them.
 *
 * <p>Progress is added up from the activities instead of being counted along the way, so it is
 * right for activities that arrive late or before the challenge itself.
 */
@Repository
public class ChallengeRepository {

    private static final String CONTRIBUTION =
            """
            CASE c.goal_type
                WHEN 'DISTANCE' THEN a.distance_meters
                WHEN 'XP' THEN a.xp_earned
                ELSE 1
            END
            """;

    /** A challenge that has just reached its target, and when that happened. */
    public record Completed(UUID challengeId, String title, OffsetDateTime completedAt) {}

    private final JdbcClient jdbc;

    public ChallengeRepository(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public void addActivity(ActivityCompletedEvent event) {
        jdbc.sql(
                        """
                        INSERT INTO scoring.scored_activities
                            (event_id, squad_id, occurred_at, distance_meters, xp_earned)
                        VALUES (?, ?, ?, ?, ?)
                        """)
                .params(
                        event.eventId(),
                        event.squadId(),
                        event.occurredAt(),
                        event.distanceMeters(),
                        event.xpEarned())
                .update();
    }

    public void addChallenge(ChallengeCreatedEvent event) {
        jdbc.sql(
                        """
                        INSERT INTO scoring.challenges
                            (challenge_id, squad_id, created_by, title, goal_type, target,
                             starts_at, ends_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                        """)
                .params(
                        event.eventId(),
                        event.squadId(),
                        event.userId(),
                        event.title(),
                        event.goalType().name(),
                        event.target(),
                        event.startsAt(),
                        event.endsAt())
                .update();
    }

    /**
     * Mark the squad's open challenges that have now reached their target.
     *
     * <p>Call it while holding the squad's leaderboard row. Otherwise a challenge and an activity
     * added at the same moment could miss each other.
     *
     * @param occurredAt only look at challenges that were running at this time, or null for all
     * @return the challenges completed by this call
     */
    public List<Completed> completeReached(UUID squadId, OffsetDateTime occurredAt) {
        return jdbc.sql(
                        """
                        UPDATE scoring.challenges AS done
                        SET completed_at = reached.at
                        FROM (
                            SELECT running.challenge_id, min(running.occurred_at) AS at
                            FROM (
                                SELECT c.challenge_id, c.target, a.occurred_at,
                                       sum(%s) OVER (
                                           PARTITION BY c.challenge_id
                                           ORDER BY a.occurred_at, a.event_id) AS total
                                FROM scoring.challenges c
                                JOIN scoring.scored_activities a
                                    ON a.squad_id = c.squad_id
                                    AND a.occurred_at >= c.starts_at
                                    AND a.occurred_at < c.ends_at
                                WHERE c.squad_id = :squadId
                                  AND c.completed_at IS NULL
                                  AND (CAST(:occurredAt AS timestamptz) IS NULL
                                       OR (CAST(:occurredAt AS timestamptz) >= c.starts_at
                                           AND CAST(:occurredAt AS timestamptz) < c.ends_at))
                            ) running
                            WHERE running.total >= running.target
                            GROUP BY running.challenge_id
                        ) reached
                        WHERE done.challenge_id = reached.challenge_id
                        RETURNING done.challenge_id, done.title, done.completed_at
                        """
                                .formatted(CONTRIBUTION))
                .param("squadId", squadId)
                .param("occurredAt", occurredAt)
                .query((row, number) ->
                        new Completed(
                                row.getObject("challenge_id", UUID.class),
                                row.getString("title"),
                                row.getObject("completed_at", OffsetDateTime.class)))
                .list();
    }

    /** Return the squad's challenges with their progress, the last to end first. */
    public List<ChallengeResponse> findBySquad(UUID squadId, int limit) {
        return jdbc.sql(
                        """
                        SELECT c.*, coalesce((
                            SELECT sum(%s) FROM scoring.scored_activities a
                            WHERE a.squad_id = c.squad_id
                              AND a.occurred_at >= c.starts_at
                              AND a.occurred_at < c.ends_at), 0) AS progress
                        FROM scoring.challenges c
                        WHERE c.squad_id = :squadId
                        ORDER BY c.ends_at DESC, c.challenge_id
                        LIMIT :limit
                        """
                                .formatted(CONTRIBUTION))
                .param("squadId", squadId)
                .param("limit", limit)
                .query((row, number) ->
                        new ChallengeResponse(
                                row.getObject("challenge_id", UUID.class),
                                row.getString("title"),
                                GoalType.valueOf(row.getString("goal_type")),
                                row.getDouble("target"),
                                row.getDouble("progress"),
                                row.getObject("starts_at", OffsetDateTime.class),
                                row.getObject("ends_at", OffsetDateTime.class),
                                row.getObject("completed_at", OffsetDateTime.class)))
                .list();
    }
}
