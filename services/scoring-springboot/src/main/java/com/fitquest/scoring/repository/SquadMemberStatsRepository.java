package com.fitquest.scoring.repository;

import com.fitquest.scoring.entity.SquadMemberStats;
import com.fitquest.scoring.entity.SquadMemberStatsId;
import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/** Repository for per-member squad metrics and ordered leaderboard queries. */
public interface SquadMemberStatsRepository
        extends JpaRepository<SquadMemberStats, SquadMemberStatsId> {

    /** Return all member stats for a squad ranked by XP descending, then earliest activity. */
    @Query(
            """
            SELECT m FROM SquadMemberStats m
            WHERE m.id.squadId = :squadId
            ORDER BY m.totalXp DESC, m.lastActiveAt ASC
            """)
    List<SquadMemberStats> findRankedMembersBySquadId(@Param("squadId") UUID squadId);

    /** Count distinct active members who have contributed to the given squad. */
    long countByIdSquadId(UUID squadId);
}
