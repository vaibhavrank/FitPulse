package com.fitquest.scoring.config;

import com.fitquest.scoring.push.FirebasePushSender;
import com.fitquest.scoring.push.PushSender;
import com.google.auth.oauth2.GoogleCredentials;
import com.google.firebase.FirebaseApp;
import com.google.firebase.FirebaseOptions;
import com.google.firebase.messaging.FirebaseMessaging;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnExpression;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;

/** Push notifications through Firebase, which are off until a service account is configured. */
@Configuration
@EnableScheduling
public class PushConfig {

    private static final int TIMEOUT_MS = 10_000;

    @Bean(destroyMethod = "delete")
    @ConditionalOnExpression("!'${fitquest.push.credentials-file:}'.isBlank()")
    FirebaseApp firebaseApp(@Value("${fitquest.push.credentials-file}") Path credentialsFile)
            throws IOException {
        try (InputStream credentials = Files.newInputStream(credentialsFile)) {
            return FirebaseApp.initializeApp(
                    FirebaseOptions.builder()
                            .setCredentials(GoogleCredentials.fromStream(credentials))
                            .setConnectTimeout(TIMEOUT_MS)
                            .setReadTimeout(TIMEOUT_MS)
                            .build());
        }
    }

    @Bean
    @ConditionalOnExpression("!'${fitquest.push.credentials-file:}'.isBlank()")
    PushSender firebasePushSender(FirebaseApp app) {
        return new FirebasePushSender(FirebaseMessaging.getInstance(app));
    }
}
