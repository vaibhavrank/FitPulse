package com.fitquest.scoring.controller;

import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fitquest.scoring.config.TestTokens;
import com.fitquest.scoring.dto.SquadChallengeProgressResponse;
import com.fitquest.scoring.service.ChallengeService;
import com.fitquest.scoring.service.LeaderboardQueryService;
import com.fitquest.scoring.service.SquadNotFoundException;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;

@WebMvcTest(ChallengeController.class)
@WithMockUser
@TestPropertySource(properties = "fitquest.jwt.secret=" + TestTokens.SECRET)
class ChallengeControllerTest {

    @Autowired private MockMvc mockMvc;

    @MockBean private LeaderboardQueryService leaderboardQueryService;
    @MockBean private ChallengeService challengeService;

    @Test
    void returnsSquadChallengeProgress() throws Exception {
        UUID squadId = UUID.randomUUID();
        OffsetDateTime timestamp = OffsetDateTime.of(2026, 12, 10, 12, 30, 0, 0, ZoneOffset.UTC);

        SquadChallengeProgressResponse response =
                new SquadChallengeProgressResponse(
                        squadId,
                        1500L,
                        15200.5,
                        5,
                        2,
                        6,
                        LocalDate.of(2026, 12, 10),
                        3L,
                        timestamp);
        when(leaderboardQueryService.getChallengeProgress(squadId)).thenReturn(response);

        mockMvc.perform(get("/api/v1/challenges/{squadId}/progress", squadId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.squad_id").value(squadId.toString()))
                .andExpect(jsonPath("$.total_xp").value(1500))
                .andExpect(jsonPath("$.total_distance_meters").value(15200.5))
                .andExpect(jsonPath("$.total_activities").value(5))
                .andExpect(jsonPath("$.territories_controlled").value(2))
                .andExpect(jsonPath("$.current_streak_days").value(6))
                .andExpect(jsonPath("$.last_activity_date").value("2026-12-10"))
                .andExpect(jsonPath("$.active_member_count").value(3));
    }

    @Test
    void returns404WhenSquadChallengeStatsAreMissing() throws Exception {
        UUID squadId = UUID.randomUUID();
        when(leaderboardQueryService.getChallengeProgress(squadId))
                .thenThrow(new SquadNotFoundException(squadId));

        mockMvc.perform(get("/api/v1/challenges/{squadId}/progress", squadId))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error").value("not_found"));
    }
}
