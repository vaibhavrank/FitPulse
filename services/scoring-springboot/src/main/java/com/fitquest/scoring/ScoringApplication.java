package com.fitquest.scoring;

import com.fitquest.scoring.config.AdminProperties;
import com.fitquest.scoring.config.JwtProperties;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.EnableConfigurationProperties;

/** Entrypoint for the FitQuest scoring and CQRS query service. */
@SpringBootApplication
@EnableConfigurationProperties({AdminProperties.class, JwtProperties.class})
public class ScoringApplication {

    public static void main(String[] args) {
        SpringApplication.run(ScoringApplication.class, args);
    }
}
