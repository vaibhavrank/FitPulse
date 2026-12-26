package com.fitquest.scoring.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

/** Operator authentication settings for /api/v1/admin/** endpoints. */
@ConfigurationProperties(prefix = "fitquest.admin")
public record AdminProperties(String apiKey) {}
