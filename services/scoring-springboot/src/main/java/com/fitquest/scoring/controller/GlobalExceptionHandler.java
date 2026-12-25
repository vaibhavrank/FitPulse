package com.fitquest.scoring.controller;

import com.fitquest.scoring.service.SquadNotFoundException;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

/** Maps domain query exceptions to structured JSON HTTP error responses. */
@RestControllerAdvice
public class GlobalExceptionHandler {

    @ExceptionHandler(SquadNotFoundException.class)
    public ResponseEntity<Map<String, Object>> handleSquadNotFound(SquadNotFoundException ex) {
        return ResponseEntity.status(HttpStatus.NOT_FOUND)
                .body(
                        Map.of(
                                "error", "not_found",
                                "message", ex.getMessage(),
                                "timestamp", OffsetDateTime.now(ZoneOffset.UTC)));
    }
}
