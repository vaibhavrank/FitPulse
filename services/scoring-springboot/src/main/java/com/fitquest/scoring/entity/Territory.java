package com.fitquest.scoring.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.hibernate.annotations.Immutable;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/**
 * Current controller of a map area. Read-only here: rival squads can claim an area at the same
 * moment, so it is written only by {@link com.fitquest.scoring.repository.TerritoryRepository}'s
 * atomic claim.
 */
@Entity
@Immutable
@Table(name = "territories", schema = "scoring")
public class Territory {

    @Id
    @Column(name = "territory_id", nullable = false, length = 128)
    private String territoryId;

    @Column(name = "squad_id", nullable = false)
    private UUID squadId;

    @Column(name = "user_id", nullable = false)
    private UUID userId;

    @Column(name = "claimed_at", nullable = false)
    private OffsetDateTime claimedAt;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "boundary", nullable = false)
    private List<List<Double>> boundary;

    @Column(name = "center_longitude", nullable = false)
    private double centerLongitude;

    @Column(name = "center_latitude", nullable = false)
    private double centerLatitude;

    protected Territory() {}

    public String getTerritoryId() {
        return territoryId;
    }

    public UUID getSquadId() {
        return squadId;
    }

    public OffsetDateTime getClaimedAt() {
        return claimedAt;
    }

    public List<List<Double>> getBoundary() {
        return boundary;
    }
}
