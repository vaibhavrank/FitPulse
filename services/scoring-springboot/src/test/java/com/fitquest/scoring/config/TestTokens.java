package com.fitquest.scoring.config;

import com.nimbusds.jose.JOSEException;
import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.crypto.MACSigner;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import java.time.Instant;
import java.util.Date;
import java.util.UUID;

/** Creates access tokens shaped like those of the ingestion service. */
public final class TestTokens {

    public static final String SECRET = "test-only-signing-key-0123456789abcdef";

    private TestTokens() {}

    public static String valid() {
        return create(SECRET, SecurityConfig.TOKEN_ISSUER, Instant.now().plusSeconds(900));
    }

    static String create(String secret, String issuer, Instant expiresAt) {
        JWTClaimsSet claims =
                new JWTClaimsSet.Builder()
                        .issuer(issuer)
                        .subject(UUID.randomUUID().toString())
                        .expirationTime(Date.from(expiresAt))
                        .build();
        SignedJWT jwt = new SignedJWT(new JWSHeader(JWSAlgorithm.HS256), claims);
        try {
            jwt.sign(new MACSigner(secret));
        } catch (JOSEException e) {
            throw new IllegalStateException(e);
        }
        return jwt.serialize();
    }
}
