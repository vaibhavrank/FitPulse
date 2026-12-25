package com.fitquest.scoring.controller;

import com.fitquest.scoring.dto.SquadChallengeProgressResponse;
import com.fitquest.scoring.service.LeaderboardQueryService;
import java.util.UUID;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** CQRS read endpoint for active squad challenge progress and streaks. */
@RestController
@RequestMapping("/api/v1/challenges")
public class ChallengeController {

    private final LeaderboardQueryService leaderboardQueryService;

    public ChallengeController(LeaderboardQueryService leaderboardQueryService) {
        this.leaderboardQueryService = leaderboardQueryService;
    }

    @GetMapping("/{squadId}/progress")
    public SquadChallengeProgressResponse getChallengeProgress(@PathVariable UUID squadId) {
        return leaderboardQueryService.getChallengeProgress(squadId);
    }
}
