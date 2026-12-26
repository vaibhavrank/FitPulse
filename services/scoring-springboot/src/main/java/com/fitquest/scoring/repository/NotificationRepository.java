package com.fitquest.scoring.repository;

import com.fitquest.scoring.dto.MemberUpdatedEvent;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/** Alerts waiting to be sent, and the phones to send them to. */
@Repository
public class NotificationRepository {

    /** Kinds of alert, stored by name. */
    public enum Kind {
        CHALLENGE_COMPLETED,
        TERRITORY_LOST,
        STREAK_AT_RISK
    }

    public record Pending(UUID id, UUID squadId, Kind kind, String subject) {}

    public record Phone(String token, String squadName) {}

    private final JdbcClient jdbc;

    public NotificationRepository(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /** Replace what is known about a member, unless something newer is already stored. */
    public void replaceMember(MemberUpdatedEvent event) {
        int updated =
                jdbc.sql(
                                """
                                INSERT INTO scoring.members AS m (user_id, updated_at) VALUES (?, ?)
                                ON CONFLICT (user_id) DO UPDATE SET updated_at = excluded.updated_at
                                WHERE m.updated_at < excluded.updated_at
                                """)
                        .params(event.userId(), event.occurredAt())
                        .update();
        if (updated == 0) {
            return;
        }
        jdbc.sql("DELETE FROM scoring.member_squads WHERE user_id = ?")
                .param(event.userId())
                .update();
        for (MemberUpdatedEvent.MemberSquad squad : event.squads()) {
            jdbc.sql(
                            """
                            INSERT INTO scoring.member_squads (squad_id, user_id, squad_name)
                            VALUES (?, ?, ?) ON CONFLICT DO NOTHING
                            """)
                    .params(squad.squadId(), event.userId(), squad.name())
                    .update();
        }
        jdbc.sql("DELETE FROM scoring.member_devices WHERE user_id = ?")
                .param(event.userId())
                .update();
        for (String token : event.deviceTokens()) {
            // Another user may have signed in on this phone since this event was created.
            jdbc.sql(
                            """
                            INSERT INTO scoring.member_devices AS d (token, user_id, updated_at)
                            VALUES (?, ?, ?)
                            ON CONFLICT (token) DO UPDATE
                            SET user_id = excluded.user_id, updated_at = excluded.updated_at
                            WHERE d.updated_at < excluded.updated_at
                            """)
                    .params(token, event.userId(), event.occurredAt())
                    .update();
        }
    }

    /** Save an alert to send. A second one with the same key is ignored. */
    public void add(UUID squadId, Kind kind, String subject, String dedupKey) {
        jdbc.sql(
                        """
                        INSERT INTO scoring.notifications (squad_id, kind, subject, dedup_key)
                        VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING
                        """)
                .params(squadId, kind.name(), subject, dedupKey)
                .update();
    }

    /** Save an alert for each squad that has a streak and has not been active today (UTC). */
    public int addStreaksAtRisk(LocalDate today, int minDays) {
        return jdbc.sql(
                        """
                        INSERT INTO scoring.notifications (squad_id, kind, subject, dedup_key)
                        SELECT squad_id, 'STREAK_AT_RISK', current_streak_days,
                               'streak:' || squad_id || ':' || CAST(:today AS date)
                        FROM scoring.squad_leaderboards
                        WHERE current_streak_days >= :minDays
                          AND last_activity_date = CAST(:today AS date) - 1
                        ON CONFLICT DO NOTHING
                        """)
                .param("today", today)
                .param("minDays", minDays)
                .update();
    }

    /** Lock the next alert to send. Lost territories wait, so that one alert can cover them all. */
    public Optional<Pending> lockNext(OffsetDateTime territoriesBefore) {
        return jdbc.sql(
                        """
                        SELECT notification_id, squad_id, kind, subject FROM scoring.notifications
                        WHERE sent_at IS NULL AND (kind <> 'TERRITORY_LOST' OR created_at < ?)
                        ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED
                        """)
                .param(territoriesBefore)
                .query((row, number) ->
                        new Pending(
                                row.getObject("notification_id", UUID.class),
                                row.getObject("squad_id", UUID.class),
                                Kind.valueOf(row.getString("kind")),
                                row.getString("subject")))
                .optional();
    }

    public void markSent(UUID id) {
        jdbc.sql("UPDATE scoring.notifications SET sent_at = now() WHERE notification_id = ?")
                .param(id)
                .update();
    }

    /** Mark all of a squad's waiting alerts of one kind as sent, and return how many there were. */
    public int markAllSent(UUID squadId, Kind kind) {
        return jdbc.sql(
                        """
                        UPDATE scoring.notifications SET sent_at = now()
                        WHERE squad_id = ? AND kind = ? AND sent_at IS NULL
                        """)
                .params(squadId, kind.name())
                .update();
    }

    public int deleteUnsentBefore(OffsetDateTime time) {
        return jdbc.sql(
                        "DELETE FROM scoring.notifications WHERE sent_at IS NULL AND created_at < ?")
                .param(time)
                .update();
    }

    public void deleteSentBefore(OffsetDateTime time) {
        jdbc.sql("DELETE FROM scoring.notifications WHERE sent_at < ?").param(time).update();
    }

    public List<Phone> findPhones(UUID squadId) {
        return jdbc.sql(
                        """
                        SELECT d.token, s.squad_name FROM scoring.member_squads s
                        JOIN scoring.member_devices d USING (user_id)
                        WHERE s.squad_id = ?
                        """)
                .param(squadId)
                .query((row, number) ->
                        new Phone(row.getString("token"), row.getString("squad_name")))
                .list();
    }

    public void deletePhone(String token) {
        jdbc.sql("DELETE FROM scoring.member_devices WHERE token = ?").param(token).update();
    }
}
