package com.fitquest.scoring.controller;

import com.fitquest.scoring.dto.TerritoryResponse;
import com.fitquest.scoring.service.TerritoryService;
import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Read endpoint for the territory map. */
@RestController
@RequestMapping("/api/v1/territories")
public class TerritoryController {

    private final TerritoryService territoryService;

    public TerritoryController(TerritoryService territoryService) {
        this.territoryService = territoryService;
    }

    /** Return up to 2,000 claimed areas in the visible part of the map, latest first. */
    @GetMapping
    public List<TerritoryResponse> getTerritories(
            @RequestParam double west,
            @RequestParam double south,
            @RequestParam double east,
            @RequestParam double north) {
        return territoryService.findInBox(west, south, east, north);
    }
}
