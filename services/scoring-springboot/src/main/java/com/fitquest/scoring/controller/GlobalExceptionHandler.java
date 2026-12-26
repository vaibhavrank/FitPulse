package com.fitquest.scoring.controller;

import com.fitquest.scoring.service.SquadNotFoundException;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Map;
import java.util.stream.Collectors;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

/** Maps domain and operator exceptions to structured JSON HTTP error responses. */
@RestControllerAdvice
public class GlobalExceptionHandler {

    @ExceptionHandler(SquadNotFoundException.class)
    public ResponseEntity<Map<String, Object>> handleSquadNotFound(SquadNotFoundException ex) {
        return errorResponse(HttpStatus.NOT_FOUND, "not_found", ex.getMessage());
    }

    @ExceptionHandler(UnauthorizedAdminException.class)
    public ResponseEntity<Map<String, Object>> handleUnauthorized(UnauthorizedAdminException ex) {
        return errorResponse(HttpStatus.UNAUTHORIZED, "unauthorized", ex.getMessage());
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<Map<String, Object>> handleValidation(
            MethodArgumentNotValidException ex) {
        String details =
                ex.getBindingResult().getFieldErrors().stream()
                        .map(err -> err.getField() + " " + err.getDefaultMessage())
                        .sorted()
                        .collect(Collectors.joining(", "));
        return errorResponse(HttpStatus.BAD_REQUEST, "validation_error", details);
    }

    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<Map<String, Object>> handleBadRequest(IllegalArgumentException ex) {
        return errorResponse(HttpStatus.BAD_REQUEST, "bad_request", ex.getMessage());
    }

    private ResponseEntity<Map<String, Object>> errorResponse(
            HttpStatus status, String error, String message) {
        return ResponseEntity.status(status)
                .body(
                        Map.of(
                                "error",
                                error,
                                "message",
                                message != null ? message : "",
                                "timestamp",
                                OffsetDateTime.now(ZoneOffset.UTC)));
    }
}
