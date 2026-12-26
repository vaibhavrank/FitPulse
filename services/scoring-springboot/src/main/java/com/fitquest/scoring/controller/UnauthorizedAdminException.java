package com.fitquest.scoring.controller;

/** Raised when an operator request to /api/v1/admin/** lacks a valid X-Admin-Api-Key. */
public class UnauthorizedAdminException extends RuntimeException {

    public UnauthorizedAdminException(String message) {
        super(message);
    }
}
