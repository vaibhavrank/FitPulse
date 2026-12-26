package com.fitquest.scoring.dto;

import java.util.UUID;

/** What every Kafka event has in common. */
public interface DomainEvent {

    UUID eventId();

    UUID squadId();
}
