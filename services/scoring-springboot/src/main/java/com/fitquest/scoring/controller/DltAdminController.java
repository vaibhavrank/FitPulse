package com.fitquest.scoring.controller;

import com.fitquest.scoring.config.AdminProperties;
import com.fitquest.scoring.dto.DltMessageResponse;
import com.fitquest.scoring.dto.DltReplayRequest;
import com.fitquest.scoring.dto.DltReplayResponse;
import com.fitquest.scoring.service.DltReplayService;
import jakarta.validation.Valid;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.List;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Secured operator endpoints for inspecting and replaying dead-lettered activity events. */
@RestController
@RequestMapping("/api/v1/admin/dlt")
public class DltAdminController {

    public static final String ADMIN_API_KEY_HEADER = "X-Admin-Api-Key";

    private final AdminProperties adminProperties;
    private final DltReplayService dltReplayService;

    public DltAdminController(AdminProperties adminProperties, DltReplayService dltReplayService) {
        this.adminProperties = adminProperties;
        this.dltReplayService = dltReplayService;
    }

    @GetMapping("/messages")
    public List<DltMessageResponse> listDltMessages(
            @RequestHeader(value = ADMIN_API_KEY_HEADER, required = false) String apiKey,
            @RequestParam(defaultValue = "50") int limit) {
        verifyApiKey(apiKey);
        return dltReplayService.inspectDltMessages(limit);
    }

    @PostMapping("/replay")
    public ResponseEntity<DltReplayResponse> replayDltEvent(
            @RequestHeader(value = ADMIN_API_KEY_HEADER, required = false) String apiKey,
            @Valid @RequestBody DltReplayRequest request) {
        verifyApiKey(apiKey);
        return ResponseEntity.accepted().body(dltReplayService.replayEvent(request));
    }

    private void verifyApiKey(String providedKey) {
        String configuredKey = adminProperties.apiKey();
        if (configuredKey == null
                || configuredKey.isBlank()
                || providedKey == null
                || providedKey.isBlank()) {
            throw new UnauthorizedAdminException("Missing or invalid X-Admin-Api-Key header");
        }
        boolean matched =
                MessageDigest.isEqual(
                        configuredKey.getBytes(StandardCharsets.UTF_8),
                        providedKey.getBytes(StandardCharsets.UTF_8));
        if (!matched) {
            throw new UnauthorizedAdminException("Missing or invalid X-Admin-Api-Key header");
        }
    }
}
