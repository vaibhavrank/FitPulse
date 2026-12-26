package com.fitquest.scoring.controller;

import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fitquest.scoring.config.TestTokens;
import com.fitquest.scoring.dto.TerritoryResponse;
import com.fitquest.scoring.service.TerritoryService;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;

@WebMvcTest(TerritoryController.class)
@WithMockUser
@TestPropertySource(properties = "fitquest.jwt.secret=" + TestTokens.SECRET)
class TerritoryControllerTest {

    @Autowired private MockMvc mockMvc;

    @MockBean private TerritoryService territoryService;

    @Test
    void returnsTheAreasInABoxWithoutTheClaimant() throws Exception {
        UUID squadId = UUID.randomUUID();
        when(territoryService.findInBox(77.5, 12.9, 77.7, 13.1))
                .thenReturn(
                        List.of(
                                new TerritoryResponse(
                                        "H3_8960145b483ffff",
                                        squadId,
                                        OffsetDateTime.parse("2026-12-20T10:00:00Z"),
                                        List.of(List.of(77.59, 12.97)))));

        mockMvc.perform(get("/api/v1/territories?west=77.5&south=12.9&east=77.7&north=13.1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].territory_id").value("H3_8960145b483ffff"))
                .andExpect(jsonPath("$[0].squad_id").value(squadId.toString()))
                .andExpect(jsonPath("$[0].boundary[0][0]").value(77.59))
                .andExpect(jsonPath("$[0].user_id").doesNotExist());
    }

    @Test
    void requiresTheWholeBox() throws Exception {
        mockMvc.perform(get("/api/v1/territories?west=77.5")).andExpect(status().isBadRequest());
    }
}
