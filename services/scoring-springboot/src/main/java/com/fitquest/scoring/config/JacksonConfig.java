package com.fitquest.scoring.config;

import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.PropertyNamingStrategies;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Primary;

/** Jackson ObjectMapper beans for HTTP responses and snake_case Kafka contracts. */
@Configuration
public class JacksonConfig {

    /** Primary ObjectMapper for Spring MVC serialization and general JSON handling. */
    @Bean
    @Primary
    public ObjectMapper objectMapper() {
        return createBaseMapper();
    }

    /** Dedicated ObjectMapper for deserializing snake_case Kafka payloads from FastAPI. */
    @Bean(name = "kafkaObjectMapper")
    public ObjectMapper kafkaObjectMapper() {
        return createBaseMapper()
                .setPropertyNamingStrategy(PropertyNamingStrategies.SNAKE_CASE);
    }

    private ObjectMapper createBaseMapper() {
        ObjectMapper mapper = new ObjectMapper();
        mapper.registerModule(new JavaTimeModule());
        mapper.disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS);
        mapper.disable(DeserializationFeature.ADJUST_DATES_TO_CONTEXT_TIME_ZONE);
        mapper.disable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES);
        return mapper;
    }
}
