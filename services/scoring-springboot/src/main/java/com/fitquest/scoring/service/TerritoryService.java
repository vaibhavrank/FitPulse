package com.fitquest.scoring.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fitquest.scoring.dto.TerritoryClaimedEvent;
import com.fitquest.scoring.dto.TerritoryResponse;
import com.fitquest.scoring.entity.ProcessedEvent;
import com.fitquest.scoring.repository.ProcessedEventRepository;
import com.fitquest.scoring.repository.TerritoryRepository;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.Limit;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Decides which squad controls each map area. */
@Service
public class TerritoryService {

    /** Enough for a city at the size of area that the app shows. */
    static final int MAX_RESULTS = 2000;

    private static final Logger log = LoggerFactory.getLogger(TerritoryService.class);

    private final ProcessedEventRepository processedEventRepository;
    private final TerritoryRepository territoryRepository;
    private final NotificationService notificationService;
    private final ObjectMapper objectMapper;

    public TerritoryService(
            ProcessedEventRepository processedEventRepository,
            TerritoryRepository territoryRepository,
            NotificationService notificationService,
            ObjectMapper objectMapper) {
        this.processedEventRepository = processedEventRepository;
        this.territoryRepository = territoryRepository;
        this.notificationService = notificationService;
        this.objectMapper = objectMapper;
    }

    /** Apply a claim once. A claim made before the current one changes nothing. */
    @Transactional
    public void processTerritoryClaimed(TerritoryClaimedEvent event) {
        if (processedEventRepository.existsById(event.eventId())) {
            log.info("Skipping duplicate territory event event_id={}", event.eventId());
            return;
        }

        OffsetDateTime claimedAt = event.occurredAt().withOffsetSameInstant(ZoneOffset.UTC);
        // The ring repeats its first point at the end.
        List<List<Double>> boundary = event.polygonCoordinates();
        List<List<Double>> corners = boundary.subList(0, boundary.size() - 1);
        UUID previous = territoryRepository.lockAndFindController(event.territoryId());
        boolean controls =
                territoryRepository.claim(
                                event.territoryId(),
                                event.squadId(),
                                event.userId(),
                                claimedAt,
                                toJson(boundary),
                                average(corners, 0),
                                average(corners, 1))
                        == 1;
        if (controls && previous != null && !previous.equals(event.squadId())) {
            notificationService.territoryLost(previous, event.eventId(), claimedAt);
        }
        processedEventRepository.save(
                new ProcessedEvent(
                        event.eventId(),
                        TerritoryClaimedEvent.EVENT_TYPE,
                        event.schemaVersion(),
                        event.squadId(),
                        claimedAt,
                        null));
        log.info(
                "Processed territory event event_id={} squad_id={} territory_id={} controls={}",
                event.eventId(),
                event.squadId(),
                event.territoryId(),
                controls);
    }

    /** Return the areas in a box of the map, given in degrees. */
    @Transactional(readOnly = true)
    public List<TerritoryResponse> findInBox(double west, double south, double east, double north) {
        return territoryRepository
                .findInBox(west, south, east, north, Limit.of(MAX_RESULTS))
                .stream()
                .map(territory ->
                        new TerritoryResponse(
                                territory.getTerritoryId(),
                                territory.getSquadId(),
                                territory.getClaimedAt(),
                                territory.getBoundary()))
                .toList();
    }

    private static double average(List<List<Double>> points, int axis) {
        return points.stream().mapToDouble(point -> point.get(axis)).average().orElseThrow();
    }

    private String toJson(List<List<Double>> boundary) {
        try {
            return objectMapper.writeValueAsString(boundary);
        } catch (JsonProcessingException ex) {
            throw new IllegalArgumentException("Invalid polygon_coordinates", ex);
        }
    }
}
