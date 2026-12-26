package com.fitquest.scoring.config;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.validation.annotation.Validated;

/** Access token settings; the ingestion service signs tokens with the same secret. */
@Validated
@ConfigurationProperties(prefix = "fitquest.jwt")
public record JwtProperties(@NotNull @Size(min = 32) String secret) {}
