package com.fitquest.scoring.repository;

import com.fitquest.scoring.entity.Territory;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.springframework.data.domain.Limit;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.Repository;
import org.springframework.data.repository.query.Param;

/** Repository for control of map areas. */
public interface TerritoryRepository extends Repository<Territory, String> {

    /**
     * Give an area to a squad unless it was claimed later by another one.
     *
     * <p>Events of rival squads are on different partitions and can be handled in any order or at
     * the same time. One statement compares and writes, and the squad ID settles a tie, so the
     * result does not depend on that order.
     *
     * @return 1 if the claim is now the current one, 0 if a later claim stands
     */
    @Modifying
    @Query(
            nativeQuery = true,
            value =
                    """
                    INSERT INTO scoring.territories AS current
                        (territory_id, squad_id, user_id, claimed_at, boundary,
                         center_longitude, center_latitude)
                    VALUES (:territoryId, :squadId, :userId, :claimedAt,
                            CAST(:boundary AS jsonb), :centerLongitude, :centerLatitude)
                    ON CONFLICT (territory_id) DO UPDATE
                    SET squad_id = excluded.squad_id,
                        user_id = excluded.user_id,
                        claimed_at = excluded.claimed_at
                    WHERE (current.claimed_at, current.squad_id)
                        < (excluded.claimed_at, excluded.squad_id)
                    """)
    int claim(
            @Param("territoryId") String territoryId,
            @Param("squadId") UUID squadId,
            @Param("userId") UUID userId,
            @Param("claimedAt") OffsetDateTime claimedAt,
            @Param("boundary") String boundary,
            @Param("centerLongitude") double centerLongitude,
            @Param("centerLatitude") double centerLatitude);

    /** Lock an area and return the squad that controls it, or null if nobody does. */
    @Query(
            nativeQuery = true,
            value =
                    """
                    SELECT squad_id FROM scoring.territories
                    WHERE territory_id = :territoryId FOR UPDATE
                    """)
    UUID lockAndFindController(@Param("territoryId") String territoryId);

    int countBySquadId(UUID squadId);

    /** Return areas whose centre is in the box, most recently claimed first. */
    @Query(
            """
            SELECT t FROM Territory t
            WHERE t.centerLatitude BETWEEN :south AND :north
              AND t.centerLongitude BETWEEN :west AND :east
            ORDER BY t.claimedAt DESC, t.territoryId
            """)
    List<Territory> findInBox(
            @Param("west") double west,
            @Param("south") double south,
            @Param("east") double east,
            @Param("north") double north,
            Limit limit);
}
