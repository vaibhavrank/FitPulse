package com.fitquest.scoring.service;

import java.util.UUID;

/** Raised when no scoring stats exist yet for the requested squad. */
public class SquadNotFoundException extends RuntimeException {

    public SquadNotFoundException(UUID squadId) {
        super("No leaderboard stats found for squad_id=" + squadId);
    }
}
