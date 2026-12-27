package com.fitquest.scoring.service;

import java.util.List;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.apache.kafka.clients.producer.ProducerRecord;

/** Operator access to whatever carries activity events: Kafka or the PostgreSQL queue. */
public interface ActivityQueue {

    /** Read the latest dead-lettered activity events, oldest first, without removing them. */
    List<ConsumerRecord<String, String>> readDeadLetters(int limit);

    /** Publish an event and wait until it is safely stored. */
    void send(ProducerRecord<String, String> record);
}
