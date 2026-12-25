package com.fitquest.scoring.controller;

import com.fitquest.scoring.dto.SquadLeaderboardResponse;
import com.fitquest.scoring.service.LeaderboardQueryService;
import java.util.UUID;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** CQRS read endpoint for ranked squad leaderboards. */
@RestController
@RequestMapping("/api/v1/leaderboards")
public class LeaderboardController {

    private final LeaderboardQueryService leaderboardQueryService;

    public LeaderboardController(LeaderboardQueryService leaderboardQueryService) {
        this.leaderboardQueryService = leaderboardQueryService;
    }

    @GetMapping("/{squadId}")
    public SquadLeaderboardResponse getSquadLeaderboard(@PathVariable UUID squadId) {
        return leaderboardQueryService.getSquadLeaderboard(squadId);
    }
}
