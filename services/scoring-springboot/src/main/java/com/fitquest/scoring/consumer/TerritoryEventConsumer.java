package com.fitquest.scoring.consumer;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fitquest.scoring.dto.TerritoryClaimedEvent;
import com.fitquest.scoring.service.TerritoryService;
import jakarta.validation.Validator;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;

/** Kafka listener consuming TerritoryClaimedEvent messages keyed by squad_id. */
@Component
public class TerritoryEventConsumer extends DomainEventConsumer<TerritoryClaimedEvent> {

    private final TerritoryService territoryService;

    public TerritoryEventConsumer(
            @Qualifier("kafkaObjectMapper") ObjectMapper kafkaObjectMapper,
            Validator validator,
            TerritoryService territoryService) {
        super(kafkaObjectMapper, validator, TerritoryClaimedEvent.class);
        this.territoryService = territoryService;
    }

    @KafkaListener(
            topics = "${fitquest.kafka.topics.territories:fitquest.territories}",
            groupId = "${spring.kafka.consumer.group-id}-territories")
    public void consume(ConsumerRecord<String, String> record) {
        consumeRecord(record);
    }

    @Override
    void handle(TerritoryClaimedEvent event) {
        territoryService.processTerritoryClaimed(event);
    }
}
