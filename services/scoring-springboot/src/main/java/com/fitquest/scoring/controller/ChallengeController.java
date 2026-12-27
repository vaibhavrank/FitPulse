package com.fitquest.scoring.controller;

import com.fitquest.scoring.dto.ChallengeResponse;
import com.fitquest.scoring.dto.SquadChallengeProgressResponse;
import com.fitquest.scoring.service.ChallengeService;
import com.fitquest.scoring.service.LeaderboardQueryService;
import java.util.List;
import java.util.UUID;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** CQRS read endpoints for squad challenges and squad totals. */
@RestController
@RequestMapping("/api/v1/challenges")
public class ChallengeController {

    private final LeaderboardQueryService leaderboardQueryService;
    private final ChallengeService challengeService;

    public ChallengeController(
            LeaderboardQueryService leaderboardQueryService, ChallengeService challengeService) {
        this.leaderboardQueryService = leaderboardQueryService;
        this.challengeService = challengeService;
    }

    /** Return the squad's 50 latest challenges with their progress. */
    @GetMapping("/{squadId}")
    public List<ChallengeResponse> getChallenges(@PathVariable UUID squadId) {
        return challengeService.findBySquad(squadId);
    }

    @GetMapping("/{squadId}/progress")
    public SquadChallengeProgressResponse getChallengeProgress(@PathVariable UUID squadId) {
        return leaderboardQueryService.getChallengeProgress(squadId);
    }
}
