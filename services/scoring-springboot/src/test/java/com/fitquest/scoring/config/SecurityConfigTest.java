package com.fitquest.scoring.config;

import static org.mockito.Mockito.verifyNoInteractions;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fitquest.scoring.controller.ChallengeController;
import com.fitquest.scoring.controller.LeaderboardController;
import com.fitquest.scoring.service.ChallengeService;
import com.fitquest.scoring.service.LeaderboardQueryService;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;

@WebMvcTest({LeaderboardController.class, ChallengeController.class})
@Import(SecurityConfig.class)
@TestPropertySource(properties = "fitquest.jwt.secret=" + TestTokens.SECRET)
class SecurityConfigTest {

    private static final String LEADERBOARD = "/api/v1/leaderboards/" + UUID.randomUUID();
    private static final String CHALLENGE = "/api/v1/challenges/" + UUID.randomUUID() + "/progress";

    @Autowired private MockMvc mockMvc;

    @MockBean private LeaderboardQueryService leaderboardQueryService;
    @MockBean private ChallengeService challengeService;

    @Test
    void acceptsTokensFromTheIngestionService() throws Exception {
        for (String url : List.of(LEADERBOARD, CHALLENGE)) {
            mockMvc.perform(get(url).header("Authorization", "Bearer " + TestTokens.valid()))
                    .andExpect(status().isOk());
        }
    }

    @Test
    void rejectsMissingForgedAndExpiredTokens() throws Exception {
        Instant later = Instant.now().plusSeconds(900);
        String issuer = SecurityConfig.TOKEN_ISSUER;
        List<String> badTokens =
                List.of(
                        "nonsense",
                        TestTokens.create("x".repeat(32), issuer, later),
                        TestTokens.create(TestTokens.SECRET, "someone-else", later),
                        TestTokens.create(
                                TestTokens.SECRET, issuer, Instant.now().minusSeconds(120)));

        for (String url : List.of(LEADERBOARD, CHALLENGE)) {
            mockMvc.perform(get(url)).andExpect(status().isUnauthorized());
            for (String token : badTokens) {
                mockMvc.perform(get(url).header("Authorization", "Bearer " + token))
                        .andExpect(status().isUnauthorized());
            }
        }
        verifyNoInteractions(leaderboardQueryService);
    }
}
