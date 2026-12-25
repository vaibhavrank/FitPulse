package com.fitquest.scoring.repository;

import com.fitquest.scoring.entity.SquadLeaderboard;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

/** Repository for squad-level aggregated stats in scoring.squad_leaderboards. */
public interface SquadLeaderboardRepository extends JpaRepository<SquadLeaderboard, UUID> {}
