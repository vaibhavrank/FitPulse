package com.fitquest.scoring.dto;

import java.util.UUID;

/** What every Kafka event has in common. */
public interface DomainEvent {

    UUID eventId();

    /** The squad that the event is about, or null if it is not about one squad. */
    UUID squadId();
}
