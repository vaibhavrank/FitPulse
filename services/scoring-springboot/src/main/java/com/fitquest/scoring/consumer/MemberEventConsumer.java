package com.fitquest.scoring.consumer;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fitquest.scoring.dto.MemberUpdatedEvent;
import com.fitquest.scoring.service.NotificationService;
import jakarta.validation.Validator;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;

/** Kafka listener consuming MemberUpdatedEvent messages keyed by user_id. */
@Component
public class MemberEventConsumer extends DomainEventConsumer<MemberUpdatedEvent> {

    private final NotificationService notificationService;

    public MemberEventConsumer(
            @Qualifier("kafkaObjectMapper") ObjectMapper kafkaObjectMapper,
            Validator validator,
            NotificationService notificationService) {
        super(kafkaObjectMapper, validator, MemberUpdatedEvent.class);
        this.notificationService = notificationService;
    }

    @KafkaListener(
            topics = "${fitquest.kafka.topics.members:fitquest.members}",
            groupId = "${spring.kafka.consumer.group-id}-members")
    public void consume(ConsumerRecord<String, String> record) {
        consumeRecord(record);
    }

    @Override
    void handle(MemberUpdatedEvent event) {
        notificationService.processMemberUpdated(event);
    }
}
