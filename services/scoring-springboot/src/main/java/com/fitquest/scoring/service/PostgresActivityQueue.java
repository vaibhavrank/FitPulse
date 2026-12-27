package com.fitquest.scoring.service;

import com.fitquest.scoring.repository.EventQueueRepository;
import java.util.List;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.apache.kafka.clients.producer.ProducerRecord;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

/** Operator access to activity events in the PostgreSQL queue. */
@Component
@ConditionalOnProperty(name = "fitquest.event-queue", havingValue = "postgres")
public class PostgresActivityQueue implements ActivityQueue {

    private final EventQueueRepository repository;
    private final String deadLetterTopic;

    public PostgresActivityQueue(
            EventQueueRepository repository,
            @Value("${fitquest.kafka.topics.activities-dlt:fitquest.activities.DLT}")
                    String deadLetterTopic) {
        this.repository = repository;
        this.deadLetterTopic = deadLetterTopic;
    }

    @Override
    public List<ConsumerRecord<String, String>> readDeadLetters(int limit) {
        return repository.findLatest(deadLetterTopic, limit);
    }

    @Override
    public void send(ProducerRecord<String, String> record) {
        repository.add(record.topic(), record.key(), record.value(), record.headers());
    }
}
