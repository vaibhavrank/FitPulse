package com.fitquest.scoring.entity;

import jakarta.persistence.Column;
import jakarta.persistence.EmbeddedId;
import jakarta.persistence.Entity;
import jakarta.persistence.Index;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.UUID;

/** Individual member contributions within a squad persisted in scoring.squad_member_stats. */
@Entity
@Table(
        name = "squad_member_stats",
        schema = "scoring",
        indexes = {
            @Index(name = "idx_squad_member_stats_ranking", columnList = "squad_id, total_xp")
        })
public class SquadMemberStats {

    @EmbeddedId
    private SquadMemberStatsId id;

    @Column(name = "total_xp", nullable = false)
    private long totalXp;

    @Column(name = "total_distance_meters", nullable = false)
    private double totalDistanceMeters;

    @Column(name = "activities_count", nullable = false)
    private int activitiesCount;

    @Column(name = "last_active_at")
    private OffsetDateTime lastActiveAt;

    @Column(name = "updated_at", nullable = false)
    private OffsetDateTime updatedAt;

    protected SquadMemberStats() {}

    public SquadMemberStats(SquadMemberStatsId id) {
        this.id = id;
        this.totalXp = 0L;
        this.totalDistanceMeters = 0.0;
        this.activitiesCount = 0;
        this.updatedAt = OffsetDateTime.now(ZoneOffset.UTC);
    }

    public SquadMemberStats(UUID squadId, UUID userId) {
        this(new SquadMemberStatsId(squadId, userId));
    }

    @PrePersist
    @PreUpdate
    void touchUpdatedAt() {
        this.updatedAt = OffsetDateTime.now(ZoneOffset.UTC);
    }

    public SquadMemberStatsId getId() {
        return id;
    }

    public UUID getSquadId() {
        return id != null ? id.getSquadId() : null;
    }

    public UUID getUserId() {
        return id != null ? id.getUserId() : null;
    }

    public long getTotalXp() {
        return totalXp;
    }

    public void setTotalXp(long totalXp) {
        this.totalXp = totalXp;
    }

    public double getTotalDistanceMeters() {
        return totalDistanceMeters;
    }

    public void setTotalDistanceMeters(double totalDistanceMeters) {
        this.totalDistanceMeters = totalDistanceMeters;
    }

    public int getActivitiesCount() {
        return activitiesCount;
    }

    public void setActivitiesCount(int activitiesCount) {
        this.activitiesCount = activitiesCount;
    }

    public OffsetDateTime getLastActiveAt() {
        return lastActiveAt;
    }

    public void setLastActiveAt(OffsetDateTime lastActiveAt) {
        this.lastActiveAt = lastActiveAt;
    }

    public OffsetDateTime getUpdatedAt() {
        return updatedAt;
    }

    public void setUpdatedAt(OffsetDateTime updatedAt) {
        this.updatedAt = updatedAt;
    }
}
