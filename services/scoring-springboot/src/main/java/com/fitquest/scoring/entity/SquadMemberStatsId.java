package com.fitquest.scoring.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;
import java.io.Serializable;
import java.util.Objects;
import java.util.UUID;

/** Composite primary key for scoring.squad_member_stats (squad_id, user_id). */
@Embeddable
public class SquadMemberStatsId implements Serializable {

    @Column(name = "squad_id", nullable = false)
    private UUID squadId;

    @Column(name = "user_id", nullable = false)
    private UUID userId;

    protected SquadMemberStatsId() {}

    public SquadMemberStatsId(UUID squadId, UUID userId) {
        this.squadId = squadId;
        this.userId = userId;
    }

    public UUID getSquadId() {
        return squadId;
    }

    public UUID getUserId() {
        return userId;
    }

    @Override
    public boolean equals(Object o) {
        if (this == o) {
            return true;
        }
        if (!(o instanceof SquadMemberStatsId that)) {
            return false;
        }
        return Objects.equals(squadId, that.squadId) && Objects.equals(userId, that.userId);
    }

    @Override
    public int hashCode() {
        return Objects.hash(squadId, userId);
    }
}
