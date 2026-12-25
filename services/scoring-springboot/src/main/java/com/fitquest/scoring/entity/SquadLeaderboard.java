package com.fitquest.scoring.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.UUID;

/** Aggregated squad leaderboard and streak state persisted in scoring.squad_leaderboards. */
@Entity
@Table(name = "squad_leaderboards", schema = "scoring")
public class SquadLeaderboard {

    @Id
    @Column(name = "squad_id", nullable = false, updatable = false)
    private UUID squadId;

    @Column(name = "total_xp", nullable = false)
    private long totalXp;

    @Column(name = "total_distance_meters", nullable = false)
    private double totalDistanceMeters;

    @Column(name = "total_activities", nullable = false)
    private int totalActivities;

    @Column(name = "territories_controlled", nullable = false)
    private int territoriesControlled;

    @Column(name = "current_streak_days", nullable = false)
    private int currentStreakDays;

    @Column(name = "last_activity_date")
    private LocalDate lastActivityDate;

    @Column(name = "updated_at", nullable = false)
    private OffsetDateTime updatedAt;

    protected SquadLeaderboard() {}

    public SquadLeaderboard(UUID squadId) {
        this.squadId = squadId;
        this.totalXp = 0L;
        this.totalDistanceMeters = 0.0;
        this.totalActivities = 0;
        this.territoriesControlled = 0;
        this.currentStreakDays = 0;
        this.updatedAt = OffsetDateTime.now(ZoneOffset.UTC);
    }

    @PrePersist
    @PreUpdate
    void touchUpdatedAt() {
        this.updatedAt = OffsetDateTime.now(ZoneOffset.UTC);
    }

    public UUID getSquadId() {
        return squadId;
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

    public int getTotalActivities() {
        return totalActivities;
    }

    public void setTotalActivities(int totalActivities) {
        this.totalActivities = totalActivities;
    }

    public int getTerritoriesControlled() {
        return territoriesControlled;
    }

    public void setTerritoriesControlled(int territoriesControlled) {
        this.territoriesControlled = territoriesControlled;
    }

    public int getCurrentStreakDays() {
        return currentStreakDays;
    }

    public void setCurrentStreakDays(int currentStreakDays) {
        this.currentStreakDays = currentStreakDays;
    }

    public LocalDate getLastActivityDate() {
        return lastActivityDate;
    }

    public void setLastActivityDate(LocalDate lastActivityDate) {
        this.lastActivityDate = lastActivityDate;
    }

    public OffsetDateTime getUpdatedAt() {
        return updatedAt;
    }

    public void setUpdatedAt(OffsetDateTime updatedAt) {
        this.updatedAt = updatedAt;
    }
}
