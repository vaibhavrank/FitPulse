package com.fitquest.scoring.service;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import org.apache.kafka.clients.consumer.Consumer;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.apache.kafka.clients.consumer.ConsumerRecords;
import org.apache.kafka.clients.producer.ProducerRecord;
import org.apache.kafka.common.TopicPartition;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.kafka.core.ConsumerFactory;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.stereotype.Component;

/** Reads the activities dead letter topic without committing offsets, and publishes to Kafka. */
@Component
@ConditionalOnProperty(name = "fitquest.event-queue", havingValue = "kafka", matchIfMissing = true)
public class KafkaActivityQueue implements ActivityQueue {

    private static final long SEND_TIMEOUT_SECONDS = 5L;

    private final ConsumerFactory<String, String> consumerFactory;
    private final KafkaTemplate<String, String> kafkaTemplate;
    private final String deadLetterTopic;

    public KafkaActivityQueue(
            ConsumerFactory<String, String> consumerFactory,
            KafkaTemplate<String, String> kafkaTemplate,
            @Value("${fitquest.kafka.topics.activities-dlt:fitquest.activities.DLT}")
                    String deadLetterTopic) {
        this.consumerFactory = consumerFactory;
        this.kafkaTemplate = kafkaTemplate;
        this.deadLetterTopic = deadLetterTopic;
    }

    @Override
    public List<ConsumerRecord<String, String>> readDeadLetters(int limit) {
        TopicPartition dltPartition = new TopicPartition(deadLetterTopic, 0);
        List<ConsumerRecord<String, String>> found = new ArrayList<>();

        String inspectGroupId = "fitquest-dlt-inspector-" + UUID.randomUUID();
        try (Consumer<String, String> consumer =
                consumerFactory.createConsumer(inspectGroupId, "dlt-inspector")) {
            consumer.assign(List.of(dltPartition));
            Map<TopicPartition, Long> endOffsets = consumer.endOffsets(List.of(dltPartition));
            long endOffset = endOffsets.getOrDefault(dltPartition, 0L);
            if (endOffset == 0L) {
                return found;
            }
            consumer.seek(dltPartition, Math.max(0L, endOffset - limit));

            long deadline = System.currentTimeMillis() + 1500L;
            while (found.size() < limit && System.currentTimeMillis() < deadline) {
                ConsumerRecords<String, String> records = consumer.poll(Duration.ofMillis(250));
                if (records.isEmpty()) {
                    break;
                }
                for (ConsumerRecord<String, String> record : records) {
                    if (found.size() >= limit) {
                        break;
                    }
                    found.add(record);
                }
            }
        }
        return found;
    }

    @Override
    public void send(ProducerRecord<String, String> record) {
        try {
            kafkaTemplate.send(record).get(SEND_TIMEOUT_SECONDS, TimeUnit.SECONDS);
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("Interrupted while publishing an event", ex);
        } catch (ExecutionException | TimeoutException ex) {
            throw new IllegalStateException(
                    "Failed to publish an event to topic '" + record.topic() + "'", ex);
        }
    }
}
