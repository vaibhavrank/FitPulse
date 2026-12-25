package com.fitquest.scoring.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.UUID;

/** Idempotency deduplication record persisted in scoring.processed_events. */
@Entity
@Table(
        name = "processed_events",
        schema = "scoring",
        indexes = {
            @Index(
                    name = "idx_processed_events_squad_occurred",
                    columnList = "squad_id, occurred_at")
        })
public class ProcessedEvent {

    @Id
    @Column(name = "event_id", nullable = false, updatable = false)
    private UUID eventId;

    @Column(name = "event_type", nullable = false, length = 100)
    private String eventType;

    @Column(name = "schema_version", nullable = false, length = 20)
    private String schemaVersion;

    @Column(name = "squad_id", nullable = false)
    private UUID squadId;

    @Column(name = "occurred_at", nullable = false)
    private OffsetDateTime occurredAt;

    @Column(name = "processed_at", nullable = false)
    private OffsetDateTime processedAt;

    protected ProcessedEvent() {}

    public ProcessedEvent(
            UUID eventId,
            String eventType,
            String schemaVersion,
            UUID squadId,
            OffsetDateTime occurredAt,
            OffsetDateTime processedAt) {
        this.eventId = eventId;
        this.eventType = eventType;
        this.schemaVersion = schemaVersion;
        this.squadId = squadId;
        this.occurredAt = occurredAt;
        this.processedAt = processedAt != null ? processedAt : OffsetDateTime.now(ZoneOffset.UTC);
    }

    @PrePersist
    void prePersist() {
        if (this.processedAt == null) {
            this.processedAt = OffsetDateTime.now(ZoneOffset.UTC);
        }
    }

    public UUID getEventId() {
        return eventId;
    }

    public String getEventType() {
        return eventType;
    }

    public String getSchemaVersion() {
        return schemaVersion;
    }

    public UUID getSquadId() {
        return squadId;
    }

    public OffsetDateTime getOccurredAt() {
        return occurredAt;
    }

    public OffsetDateTime getProcessedAt() {
        return processedAt;
    }
}
