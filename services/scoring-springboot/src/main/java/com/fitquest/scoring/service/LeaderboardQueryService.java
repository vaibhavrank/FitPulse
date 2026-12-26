package com.fitquest.scoring.service;

import com.fitquest.scoring.dto.MemberStatResponse;
import com.fitquest.scoring.dto.SquadChallengeProgressResponse;
import com.fitquest.scoring.dto.SquadLeaderboardResponse;
import com.fitquest.scoring.entity.SquadLeaderboard;
import com.fitquest.scoring.entity.SquadMemberStats;
import com.fitquest.scoring.repository.SquadLeaderboardRepository;
import com.fitquest.scoring.repository.SquadMemberStatsRepository;
import com.fitquest.scoring.repository.TerritoryRepository;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Read-optimized CQRS query service for squad leaderboards and challenge progress. */
@Service
@Transactional(readOnly = true)
public class LeaderboardQueryService {

    private final SquadLeaderboardRepository squadLeaderboardRepository;
    private final SquadMemberStatsRepository squadMemberStatsRepository;
    private final TerritoryRepository territoryRepository;

    public LeaderboardQueryService(
            SquadLeaderboardRepository squadLeaderboardRepository,
            SquadMemberStatsRepository squadMemberStatsRepository,
            TerritoryRepository territoryRepository) {
        this.squadLeaderboardRepository = squadLeaderboardRepository;
        this.squadMemberStatsRepository = squadMemberStatsRepository;
        this.territoryRepository = territoryRepository;
    }

    /** Return squad totals alongside rank-ordered member stats (1..N). */
    public SquadLeaderboardResponse getSquadLeaderboard(UUID squadId) {
        SquadLeaderboard leaderboard = findLeaderboardOrThrow(squadId);
        List<SquadMemberStats> rankedRows =
                squadMemberStatsRepository.findRankedMembersBySquadId(squadId);

        List<MemberStatResponse> members = new ArrayList<>(rankedRows.size());
        for (int i = 0; i < rankedRows.size(); i++) {
            SquadMemberStats row = rankedRows.get(i);
            members.add(
                    new MemberStatResponse(
                            i + 1,
                            row.getUserId(),
                            row.getTotalXp(),
                            row.getTotalDistanceMeters(),
                            row.getActivitiesCount(),
                            row.getLastActiveAt()));
        }

        return new SquadLeaderboardResponse(
                leaderboard.getSquadId(),
                leaderboard.getTotalXp(),
                leaderboard.getTotalDistanceMeters(),
                leaderboard.getTotalActivities(),
                territoryRepository.countBySquadId(squadId),
                leaderboard.getCurrentStreakDays(),
                leaderboard.getLastActivityDate(),
                members,
                leaderboard.getUpdatedAt());
    }

    /** Return squad-level challenge progress and active member count. */
    public SquadChallengeProgressResponse getChallengeProgress(UUID squadId) {
        SquadLeaderboard leaderboard = findLeaderboardOrThrow(squadId);
        long activeMemberCount = squadMemberStatsRepository.countByIdSquadId(squadId);

        return new SquadChallengeProgressResponse(
                leaderboard.getSquadId(),
                leaderboard.getTotalXp(),
                leaderboard.getTotalDistanceMeters(),
                leaderboard.getTotalActivities(),
                territoryRepository.countBySquadId(squadId),
                leaderboard.getCurrentStreakDays(),
                leaderboard.getLastActivityDate(),
                activeMemberCount,
                leaderboard.getUpdatedAt());
    }

    private SquadLeaderboard findLeaderboardOrThrow(UUID squadId) {
        return squadLeaderboardRepository
                .findById(squadId)
                .orElseThrow(() -> new SquadNotFoundException(squadId));
    }
}
