package com.fitquest.scoring.repository;

import com.fitquest.scoring.entity.ProcessedEvent;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

/** Repository for idempotency deduplication checks on scoring.processed_events. */
public interface ProcessedEventRepository extends JpaRepository<ProcessedEvent, UUID> {}
