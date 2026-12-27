package com.fitquest.scoring.repository;

import com.fitquest.scoring.entity.SquadLeaderboard;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/** Repository for squad-level aggregated stats in scoring.squad_leaderboards. */
public interface SquadLeaderboardRepository extends JpaRepository<SquadLeaderboard, UUID> {

    @Modifying
    @Query(
            nativeQuery = true,
            value =
                    """
                    INSERT INTO scoring.squad_leaderboards (squad_id) VALUES (:squadId)
                    ON CONFLICT DO NOTHING
                    """)
    void createIfMissing(@Param("squadId") UUID squadId);

    /** Hold the squad's row until the transaction ends, as scoring an activity does. */
    @Query(
            nativeQuery = true,
            value =
                    """
                    SELECT squad_id FROM scoring.squad_leaderboards
                    WHERE squad_id = :squadId FOR UPDATE
                    """)
    UUID lock(@Param("squadId") UUID squadId);
}
