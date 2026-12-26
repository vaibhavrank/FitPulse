package com.fitquest.scoring.controller;

import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fitquest.scoring.config.TestTokens;
import com.fitquest.scoring.dto.MemberStatResponse;
import com.fitquest.scoring.dto.SquadLeaderboardResponse;
import com.fitquest.scoring.service.LeaderboardQueryService;
import com.fitquest.scoring.service.SquadNotFoundException;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;

@WebMvcTest(LeaderboardController.class)
@WithMockUser
@TestPropertySource(properties = "fitquest.jwt.secret=" + TestTokens.SECRET)
class LeaderboardControllerTest {

    @Autowired private MockMvc mockMvc;

    @MockBean private LeaderboardQueryService leaderboardQueryService;

    @Test
    void returnsRankedSquadLeaderboard() throws Exception {
        UUID squadId = UUID.randomUUID();
        UUID topUser = UUID.randomUUID();
        UUID secondUser = UUID.randomUUID();
        OffsetDateTime timestamp = OffsetDateTime.of(2026, 12, 10, 12, 30, 0, 0, ZoneOffset.UTC);

        SquadLeaderboardResponse response =
                new SquadLeaderboardResponse(
                        squadId,
                        900L,
                        9000.0,
                        3,
                        1,
                        4,
                        LocalDate.of(2026, 12, 10),
                        List.of(
                                new MemberStatResponse(1, topUser, 600L, 6000.0, 2, timestamp),
                                new MemberStatResponse(2, secondUser, 300L, 3000.0, 1, timestamp)),
                        timestamp);
        when(leaderboardQueryService.getSquadLeaderboard(squadId)).thenReturn(response);

        mockMvc.perform(get("/api/v1/leaderboards/{squadId}", squadId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.squad_id").value(squadId.toString()))
                .andExpect(jsonPath("$.total_xp").value(900))
                .andExpect(jsonPath("$.current_streak_days").value(4))
                .andExpect(jsonPath("$.members[0].rank").value(1))
                .andExpect(jsonPath("$.members[0].user_id").value(topUser.toString()))
                .andExpect(jsonPath("$.members[1].rank").value(2))
                .andExpect(jsonPath("$.members[1].total_xp").value(300));
    }

    @Test
    void returns404WhenSquadHasNoLeaderboardStats() throws Exception {
        UUID squadId = UUID.randomUUID();
        when(leaderboardQueryService.getSquadLeaderboard(squadId))
                .thenThrow(new SquadNotFoundException(squadId));

        mockMvc.perform(get("/api/v1/leaderboards/{squadId}", squadId))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error").value("not_found"))
                .andExpect(
                        jsonPath("$.message")
                                .value("No leaderboard stats found for squad_id=" + squadId));
    }
}
