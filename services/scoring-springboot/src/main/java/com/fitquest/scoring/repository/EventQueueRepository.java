package com.fitquest.scoring.repository;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.apache.kafka.common.header.Header;
import org.apache.kafka.common.header.Headers;
import org.apache.kafka.common.header.internals.RecordHeaders;
import org.apache.kafka.common.record.TimestampType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/**
 * Events in the queue.events table, which replaces Kafka where there is none. They are read as
 * Kafka records, with the row's id as offset, so that the same consumers handle both.
 */
@Repository
public class EventQueueRepository {

    /** Arbitrary number that identifies the queue's reader among PostgreSQL advisory locks. */
    private static final long READER_LOCK_ID = 7_203_114_002L;

    private static final TypeReference<LinkedHashMap<String, String>> HEADERS =
            new TypeReference<>() {};

    private final JdbcClient jdbc;
    private final ObjectMapper objectMapper;

    public EventQueueRepository(JdbcClient jdbc, ObjectMapper objectMapper) {
        this.jdbc = jdbc;
        this.objectMapper = objectMapper;
    }

    /**
     * Become the only reader until the transaction ends. Two instances run side by side for a
     * moment during a deployment, and could otherwise handle a squad's events out of order.
     */
    public boolean lockForReading() {
        return jdbc.sql("SELECT pg_try_advisory_xact_lock(?)")
                .param(READER_LOCK_ID)
                .query(Boolean.class)
                .single();
    }

    /** Read the oldest event of the given topics. */
    public Optional<ConsumerRecord<String, String>> findNext(Collection<String> topics) {
        return jdbc.sql("SELECT * FROM queue.events WHERE topic IN (:topics) ORDER BY id LIMIT 1")
                .param("topics", topics)
                .query(this::toRecord)
                .optional();
    }

    /** Read the latest events of a topic, oldest first. */
    public List<ConsumerRecord<String, String>> findLatest(String topic, int limit) {
        return jdbc.sql(
                        """
                        SELECT * FROM (
                            SELECT * FROM queue.events WHERE topic = ? ORDER BY id DESC LIMIT ?
                        ) latest ORDER BY id
                        """)
                .param(topic)
                .param(limit)
                .query(this::toRecord)
                .list();
    }

    public void add(String topic, String key, String payload, Headers headers) {
        Map<String, String> values = new LinkedHashMap<>();
        for (Header header : headers) {
            values.put(header.key(), new String(header.value(), StandardCharsets.UTF_8));
        }
        final String json;
        try {
            json = objectMapper.writeValueAsString(values);
        } catch (JsonProcessingException ex) {
            throw new IllegalArgumentException("Event headers cannot be written as JSON", ex);
        }
        jdbc.sql(
                        """
                        INSERT INTO queue.events (topic, event_key, payload, headers)
                        VALUES (?, ?, ?, ?::jsonb)
                        """)
                .param(topic)
                .param(key)
                .param(payload)
                .param(json)
                .update();
    }

    /** Remove an event, and return whether it was still there. */
    public boolean delete(long id) {
        return jdbc.sql("DELETE FROM queue.events WHERE id = ?").param(id).update() == 1;
    }

    private ConsumerRecord<String, String> toRecord(ResultSet row, int rowNumber)
            throws SQLException {
        Headers headers = new RecordHeaders();
        try {
            objectMapper
                    .readValue(row.getString("headers"), HEADERS)
                    .forEach((name, value) ->
                            headers.add(name, value.getBytes(StandardCharsets.UTF_8)));
        } catch (JsonProcessingException ex) {
            throw new SQLException("Unreadable headers in queue.events", ex);
        }
        String key = row.getString("event_key");
        String payload = row.getString("payload");
        return new ConsumerRecord<>(
                row.getString("topic"),
                0,
                row.getLong("id"),
                row.getTimestamp("published_at").getTime(),
                TimestampType.CREATE_TIME,
                key.length(),
                payload.length(),
                key,
                payload,
                headers,
                Optional.empty());
    }
}
