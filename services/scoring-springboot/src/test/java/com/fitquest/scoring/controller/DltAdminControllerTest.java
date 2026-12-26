package com.fitquest.scoring.controller;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fitquest.scoring.config.SecurityConfig;
import com.fitquest.scoring.config.TestTokens;
import com.fitquest.scoring.dto.DltMessageResponse;
import com.fitquest.scoring.dto.DltReplayRequest;
import com.fitquest.scoring.dto.DltReplayResponse;
import com.fitquest.scoring.service.DltReplayService;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;

@WebMvcTest(DltAdminController.class)
@Import(SecurityConfig.class)
@TestPropertySource(
        properties = {
            "fitquest.admin.api-key=test-admin-secret",
            "fitquest.jwt.secret=" + TestTokens.SECRET
        })
class DltAdminControllerTest {

    private static final String VALID_KEY = "test-admin-secret";

    @Autowired private MockMvc mockMvc;

    @MockBean private DltReplayService dltReplayService;

    @Test
    void inspectMessagesRejectsMissingOrInvalidApiKeyWith401() throws Exception {
        mockMvc.perform(get("/api/v1/admin/dlt/messages"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error").value("unauthorized"));

        mockMvc.perform(
                        get("/api/v1/admin/dlt/messages")
                                .header(DltAdminController.ADMIN_API_KEY_HEADER, "wrong-key"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error").value("unauthorized"));

        verifyNoInteractions(dltReplayService);
    }

    @Test
    void inspectMessagesReturnsDltEntriesWhenAuthorized() throws Exception {
        DltMessageResponse entry =
                new DltMessageResponse(
                        "fitquest.activities.DLT",
                        0,
                        0L,
                        Instant.parse("2026-12-26T08:00:00Z"),
                        "squad-1",
                        "{bad}",
                        "trace-1",
                        "corr-1",
                        "evt-1",
                        "java.lang.IllegalArgumentException",
                        "Invalid JSON",
                        Map.of("trace_id", "trace-1"));
        when(dltReplayService.inspectDltMessages(50)).thenReturn(List.of(entry));

        mockMvc.perform(
                        get("/api/v1/admin/dlt/messages")
                                .header(DltAdminController.ADMIN_API_KEY_HEADER, VALID_KEY))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].topic").value("fitquest.activities.DLT"))
                .andExpect(jsonPath("$[0].partition").value(0))
                .andExpect(
                        jsonPath("$[0].exception_class")
                                .value("java.lang.IllegalArgumentException"));
    }

    @Test
    void replayRejectsInvalidApiKeyWith401() throws Exception {
        String validBody =
                """
                {
                  "payload": {
                    "event_id": "550e8400-e29b-41d4-a716-446655440000",
                    "schema_version": "1.0.0",
                    "occurred_at": "2026-12-26T08:00:00Z",
                    "user_id": "123e4567-e89b-12d3-a456-426614174001",
                    "squad_id": "987fcdeb-51a2-43d7-9012-345678901234",
                    "activity_type": "RUN",
                    "distance_meters": 5000.0,
                    "duration_seconds": 1500,
                    "xp_earned": 500
                  }
                }
                """;

        mockMvc.perform(
                        post("/api/v1/admin/dlt/replay")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(validBody))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error").value("unauthorized"));

        verifyNoInteractions(dltReplayService);
    }

    @Test
    void replayRejectsInvalidPayloadWith400() throws Exception {
        String invalidBody =
                """
                {
                  "payload": {
                    "event_id": "550e8400-e29b-41d4-a716-446655440000",
                    "schema_version": "2.0.0",
                    "occurred_at": "2026-12-26T08:00:00Z",
                    "user_id": "123e4567-e89b-12d3-a456-426614174001",
                    "squad_id": "987fcdeb-51a2-43d7-9012-345678901234",
                    "activity_type": "RUN",
                    "distance_meters": -10.0,
                    "duration_seconds": 1500,
                    "xp_earned": 500
                  }
                }
                """;

        mockMvc.perform(
                        post("/api/v1/admin/dlt/replay")
                                .header(DltAdminController.ADMIN_API_KEY_HEADER, VALID_KEY)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(invalidBody))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("validation_error"));

        verifyNoInteractions(dltReplayService);
    }

    @Test
    void replayAcceptsValidPayloadWith202() throws Exception {
        UUID eventId = UUID.fromString("550e8400-e29b-41d4-a716-446655440000");
        String squadId = "987fcdeb-51a2-43d7-9012-345678901234";
        OffsetDateTime replayedAt = OffsetDateTime.of(2026, 12, 26, 8, 5, 0, 0, ZoneOffset.UTC);

        when(dltReplayService.replayEvent(any(DltReplayRequest.class)))
                .thenReturn(
                        new DltReplayResponse(
                                "replayed",
                                "fitquest.activities",
                                squadId,
                                eventId,
                                "trace-replay-1",
                                "corr-replay-1",
                                replayedAt));

        String validBody =
                """
                {
                  "payload": {
                    "event_id": "550e8400-e29b-41d4-a716-446655440000",
                    "schema_version": "1.0.0",
                    "occurred_at": "2026-12-26T08:00:00Z",
                    "user_id": "123e4567-e89b-12d3-a456-426614174001",
                    "squad_id": "987fcdeb-51a2-43d7-9012-345678901234",
                    "activity_type": "RUN",
                    "distance_meters": 5000.0,
                    "duration_seconds": 1500,
                    "xp_earned": 500
                  },
                  "trace_id": "trace-replay-1",
                  "correlation_id": "corr-replay-1"
                }
                """;

        mockMvc.perform(
                        post("/api/v1/admin/dlt/replay")
                                .header(DltAdminController.ADMIN_API_KEY_HEADER, VALID_KEY)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(validBody))
                .andExpect(status().isAccepted())
                .andExpect(jsonPath("$.status").value("replayed"))
                .andExpect(jsonPath("$.topic").value("fitquest.activities"))
                .andExpect(jsonPath("$.partition_key").value(squadId))
                .andExpect(jsonPath("$.event_id").value(eventId.toString()))
                .andExpect(jsonPath("$.trace_id").value("trace-replay-1"));
    }
}
