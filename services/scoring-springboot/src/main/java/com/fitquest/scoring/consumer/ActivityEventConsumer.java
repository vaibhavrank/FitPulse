package com.fitquest.scoring.consumer;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fitquest.scoring.dto.ActivityCompletedEvent;
import com.fitquest.scoring.service.ActivityScoringService;
import jakarta.validation.Validator;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;

/** Kafka listener consuming ActivityCompletedEvent messages keyed by squad_id. */
@Component
public class ActivityEventConsumer extends DomainEventConsumer<ActivityCompletedEvent> {

    private final ActivityScoringService scoringService;

    public ActivityEventConsumer(
            @Qualifier("kafkaObjectMapper") ObjectMapper kafkaObjectMapper,
            Validator validator,
            ActivityScoringService scoringService) {
        super(kafkaObjectMapper, validator, ActivityCompletedEvent.class);
        this.scoringService = scoringService;
    }

    @KafkaListener(
            topics = "${fitquest.kafka.topics.activities:fitquest.activities}",
            groupId = "${spring.kafka.consumer.group-id}")
    public void consume(ConsumerRecord<String, String> record) {
        consumeRecord(record);
    }

    @Override
    void handle(ActivityCompletedEvent event) {
        scoringService.processActivityCompleted(event);
    }
}
