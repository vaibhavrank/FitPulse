package com.fitquest.scoring.consumer;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fitquest.scoring.dto.ChallengeCreatedEvent;
import com.fitquest.scoring.service.ChallengeService;
import jakarta.validation.Validator;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;

/** Kafka listener consuming ChallengeCreatedEvent messages keyed by squad_id. */
@Component
public class ChallengeEventConsumer extends DomainEventConsumer<ChallengeCreatedEvent> {

    private final ChallengeService challengeService;

    public ChallengeEventConsumer(
            @Qualifier("kafkaObjectMapper") ObjectMapper kafkaObjectMapper,
            Validator validator,
            ChallengeService challengeService) {
        super(kafkaObjectMapper, validator, ChallengeCreatedEvent.class);
        this.challengeService = challengeService;
    }

    @KafkaListener(
            topics = "${fitquest.kafka.topics.challenges:fitquest.challenges}",
            groupId = "${spring.kafka.consumer.group-id}-challenges")
    public void consume(ConsumerRecord<String, String> record) {
        consumeRecord(record);
    }

    @Override
    void handle(ChallengeCreatedEvent event) {
        challengeService.processChallengeCreated(event);
    }
}
